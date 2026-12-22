import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type pg from 'pg';
import { addDeveloper } from '../src/cli/commands.ts';
import { Browser, field, formFields, setup, type Env } from './helpers.ts';

// Paket B runtime sesi 2: collections (padanan APEX_COLLECTION). Named lists of jsonb members per application session,
// used by developer code through rpx_rt.collection_* and read through the rpx_rt.collections view.
let env: Env;
before(async () => {
   env = await setup();
   await addDeveloper(env.pool, env.ws, 'admin', 'rahasia-123');
});
after(async () => { await env?.close(); });

async function newSession(user = 'iwan'): Promise<{ b: Browser; id: string }> {
   const b = new Browser(env);
   await b.login(user);
   await b.open(`${env.base}/1`);
   const ids = (await env.pool.query('select id from rpx.sessions where username = $1 order by created_at desc limit 1', [user])).rows;
   return { b, id: ids[0].id as string };
}

/** run as developer code: the workspace role, the parsing schema, the request context of one session */
async function asCode<T>(session: string | null, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
   const c = await env.pool.connect();
   try {
      await c.query('begin');
      await c.query(`set local role ws_${env.ws}`);
      await c.query(`select set_config('search_path', $1, true)`, [`${env.schema}, public`]);
      await c.query('select rpx_rt.ctx_init($1, $2, $3, $4)', ['{}', 'iwan', 'emp', session]);
      const out = await fn(c);
      await c.query('commit');
      return out;
   } catch (e) {
      await c.query('rollback');
      throw e;
   } finally {
      c.release();
   }
}
const one = async (c: pg.PoolClient, sql: string, params: unknown[] = []) => Object.values((await c.query(sql, params)).rows[0] ?? {})[0];
const rejects = (p: Promise<unknown>, re: RegExp) => assert.rejects(p, (e: Error) => { assert.match(e.message, re); return true; });

describe('collection API (rpx_rt)', () => {
   test('create, add, read, change, remove members; names ignore case; seq_id keeps counting', async () => {
      const { id } = await newSession();
      await asCode(id, async c => {
         assert.equal(await one(c, "select rpx_rt.collection_exists('keranjang')"), false);
         await c.query("select rpx_rt.collection_create('keranjang')");
         assert.equal(await one(c, "select rpx_rt.collection_exists('KERANJANG')"), true);
         assert.equal(await one(c, "select rpx_rt.collection_add('Keranjang', jsonb_build_object('nama', 'Dewi', 'jumlah', 2))"), 1);
         assert.equal(await one(c, "select rpx_rt.collection_add_member('KERANJANG', 'Agus', '3', null)"), 2);
         const rows = (await c.query("select seq_id, data, c001, c002, c003 from rpx_rt.collections where collection_name = 'KERANJANG' order by seq_id")).rows;
         assert.deepEqual(rows.map(r => r.seq_id), [1, 2]);
         assert.deepEqual(rows[0].data, { nama: 'Dewi', jumlah: 2 });
         assert.deepEqual([rows[1].c001, rows[1].c002, rows[1].c003], ['Agus', '3', null]);
         assert.equal(await one(c, "select rpx_rt.collection_count('keranjang')"), 2);
         assert.deepEqual(await one(c, "select rpx_rt.collection_get('keranjang', 1)"), { nama: 'Dewi', jumlah: 2 });

         await c.query("select rpx_rt.collection_update('keranjang', 1, '{\"nama\": \"Dewi L.\"}')");
         await c.query("select rpx_rt.collection_set('keranjang', 2, 'catatan', 'cepat')");
         await c.query("select rpx_rt.collection_set('keranjang', 2, 'c002', null)");
         assert.deepEqual(await one(c, "select rpx_rt.collection_get('keranjang', 1)"), { nama: 'Dewi L.' });
         assert.deepEqual(await one(c, "select rpx_rt.collection_get('keranjang', 2)"), { c001: 'Agus', c003: null, catatan: 'cepat' });

         await c.query("select rpx_rt.collection_delete_member('keranjang', 2)");
         assert.equal(await one(c, "select rpx_rt.collection_add('keranjang', '{}')"), 2, 'the next number after the highest');
         await c.query("select rpx_rt.collection_delete_member('keranjang', 1)");
         assert.equal(await one(c, "select rpx_rt.collection_add('keranjang', '{}')"), 3);

         await c.query("select rpx_rt.collection_truncate('keranjang')");
         assert.equal(await one(c, "select rpx_rt.collection_count('keranjang')"), 0);
         assert.equal(await one(c, "select rpx_rt.collection_exists('keranjang')"), true, 'an empty collection still exists');
         await c.query("select rpx_rt.collection_create_or_truncate('keranjang')");
         await c.query("select rpx_rt.collection_delete('keranjang')");
         await c.query("select rpx_rt.collection_delete('keranjang')");          // already gone: not an error
         assert.equal(await one(c, "select rpx_rt.collection_exists('keranjang')"), false);
         assert.equal(await one(c, "select rpx_rt.collection_count('keranjang')"), 0);
         await c.query("select rpx_rt.collection_create_or_truncate('keranjang')");
         assert.equal(await one(c, "select rpx_rt.collection_exists('keranjang')"), true);
      });
   });

   test('mistakes are told in plain words', async () => {
      const { id } = await newSession();
      await asCode(id, c => c.query("select rpx_rt.collection_create('DUA')"));
      const t = (sql: string, re: RegExp) => rejects(asCode(id, c => c.query(sql)), re);
      await t("select rpx_rt.collection_create('dua')", /Collection DUA sudah ada/);
      await t("select rpx_rt.collection_add('BELUM', '{}')", /Collection BELUM belum ada/);
      await t("select rpx_rt.collection_truncate('BELUM')", /Collection BELUM belum ada/);
      await t("select rpx_rt.collection_create('1x')", /Nama collection tidak sah: "1x"/);
      await t("select rpx_rt.collection_create('ada spasi')", /tidak sah/);
      await t("select rpx_rt.collection_add('DUA', '[1, 2]')", /harus berupa objek jsonb/);
      await t("select rpx_rt.collection_add('DUA', null)", /harus berupa objek jsonb/);
      await t(`select rpx_rt.collection_add('DUA', jsonb_build_object('x', repeat('a', 70000)))`, /terlalu besar/);
      await t(`select rpx_rt.collection_add_member('DUA', variadic array(select g::text from generate_series(1, 51) g))`, /paling banyak 50/);
      await t("select rpx_rt.collection_update('DUA', 9, '{}')", /tidak punya anggota nomor 9/);
      await t("select rpx_rt.collection_set('DUA', 9, 'x', 'y')", /tidak punya anggota nomor 9/);
      await t("select rpx_rt.collection_set('DUA', 1, ' ', 'y')", /Nama atribut .* kosong/);
   });

   test('create_from_query runs the query as the workspace role', async () => {
      const { id } = await newSession();
      await asCode(id, async c => {
         const n = await one(c, "select rpx_rt.collection_create_from_query('aktif', 'select empno, nama from karyawan where aktif order by empno;')");
         const total = await one(c, 'select count(*)::int from karyawan where aktif');
         assert.equal(n, total);
         const first = (await c.query("select data from rpx_rt.collections where collection_name = 'AKTIF' order by seq_id limit 1")).rows[0].data;
         assert.deepEqual(Object.keys(first).sort(), ['empno', 'nama']);
         // again: starts from empty
         assert.equal(await one(c, "select rpx_rt.collection_create_from_query('aktif', 'select 1 as x')"), 1);
      });
      await rejects(asCode(id, c => c.query("select rpx_rt.collection_create_from_query('X', 'select * from rpx.app_users')")), /permission denied/);
   });

   test('a session sees only its own collections; no session, no collections; the tables are out of reach', async () => {
      const a = await newSession('iwan');
      const b = await newSession('staf');
      await asCode(a.id, c => c.query("select rpx_rt.collection_create('RAHASIA'), rpx_rt.collection_add('RAHASIA', '{\"isi\": \"punya iwan\"}')"));
      await asCode(b.id, async c => {
         assert.equal(await one(c, "select count(*)::int from rpx_rt.collections where collection_name = 'RAHASIA'"), 0);
         assert.equal(await one(c, "select rpx_rt.collection_exists('RAHASIA')"), false);
         assert.equal(await one(c, "select rpx_rt.collection_get('RAHASIA', 1)"), null);
         await c.query("select rpx_rt.collection_create('RAHASIA')");     // a name of its own
         assert.equal(await one(c, "select rpx_rt.collection_count('RAHASIA')"), 0);
      });
      await rejects(asCode(null, c => c.query("select rpx_rt.collection_create('X')")), /hanya bisa dipakai di dalam sesi aplikasi/);
      await rejects(asCode('00000000-0000-4000-8000-000000000000', c => c.query("select rpx_rt.collection_create('X')")),
         /hanya bisa dipakai di dalam sesi aplikasi/);
      assert.equal(await asCode(null, c => one(c, 'select count(*)::int from rpx_rt.collections')), 0);
      await rejects(asCode(a.id, c => c.query('select * from rpx.collection_members')), /permission denied/);
      await rejects(asCode(a.id, c => c.query("insert into rpx.collections values ($1, 'X')", [b.id])), /permission denied/);
      // the session ends: its collections go with it
      await env.pool.query('delete from rpx.sessions where id = $1', [a.id]);
      assert.equal((await env.pool.query('select count(*)::int as n from rpx.collection_members where session_id = $1', [a.id])).rows[0].n, 0);
   });
});

test('BUG-016: set_item with null empties that item only', async () => {
   const items = await asCode(null, async c => {
      await c.query("select rpx_rt.ctx_init('{\"P1_A\": \"a\", \"P1_B\": \"b\"}', 'iwan', 'emp', null)");
      await c.query("do $$ begin perform rpx_rt.set_item('P1_C', 'c'); perform rpx_rt.set_item('P1_A', null); end $$");
      return one(c, 'select rpx_rt.ctx_items()');
   });
   assert.deepEqual(items, { P1_A: null, P1_B: 'b', P1_C: 'c' });
});

describe('emp page 9: salary raise proposals gathered in a collection', () => {
   const empno = async (nama: string) => String((await env.pool.query(`select empno from ${env.schema}.karyawan where nama = $1`, [nama])).rows[0].empno);
   const submit = async (b: Browser, values: Record<string, string>) => {
      const p = await b.open(`${env.base}/9`);
      return b.post(`${env.base}/9`, { ...formFields(p.body), ...values });
   };

   test('add, replace, remove and submit proposals; each user has a list of their own', async () => {
      const { b } = await newSession('iwan');
      const dewi = await empno('Dewi Lestari'), agus = await empno('Agus Prasetyo');
      const page = await b.open(`${env.base}/9`);
      assert.equal(page.statusCode, 200);
      assert.match(page.body, /Belum ada usulan\. Pilih karyawan/);

      let r = await submit(b, { P9_EMPNO: dewi, P9_PERSEN: '10', REQUEST: 'TAMBAH' });
      assert.equal(r.statusCode, 303, (/r-field__error[^>]*>([^<]*)/.exec(r.body)?.[1] ?? r.body.slice(0, 300)));
      r = await submit(b, { P9_EMPNO: agus, P9_PERSEN: '7,5', REQUEST: 'TAMBAH' });
      assert.equal(r.statusCode, 303, (/r-field__error[^>]*>([^<]*)/.exec(r.body)?.[1] ?? r.body.slice(0, 300)));
      r = await submit(b, { P9_EMPNO: dewi, P9_PERSEN: '5', REQUEST: 'TAMBAH' });      // Dewi again: replaced
      let p = await b.open(`${env.base}/9`);
      assert.match(p.body, /Usulan masuk ke daftar\./);
      const daftar = p.body.slice(p.body.indexOf('id="daftar"'), p.body.indexOf('id="ajukan"'));
      assert.equal((daftar.match(/Dewi Lestari/g) ?? []).length, 1);
      assert.match(daftar, /Agus Prasetyo/);
      assert.match(daftar, /9\.345\.000/, 'Dewi 8.900.000 + 5% = 9.345.000');
      assert.match(daftar, /7\.310\.000/, 'Agus 6.800.000 + 7,5% = 7.310.000');
      assert.match(p.body, /Jumlah usulan[\s\S]*?>2</);
      assert.match(p.body, /955\.000/, 'tambahan 445.000 + 510.000');
      assert.equal(field(p.body, 'P9_PERSEN'), '', 'the form is emptied for the next one');

      // another user's list is their own
      const staf = await newSession('staf');
      const sp = await staf.b.open(`${env.base}/9`);
      assert.match(sp.body, /Belum ada usulan\./);
      assert.doesNotMatch(sp.body, /Agus Prasetyo<\/td>/);

      r = await submit(b, { P9_EMPNO: '', REQUEST: 'HAPUS' });
      assert.equal(r.statusCode, 422);
      assert.match(r.body, /Pilih karyawan yang usulannya dihapus\./);
      r = await submit(b, { P9_EMPNO: dewi, P9_PERSEN: '60', REQUEST: 'TAMBAH' });
      assert.equal(r.statusCode, 422);
      assert.match(r.body, /Kenaikan harus antara 1 dan 50 persen\./);
      r = await submit(b, { P9_EMPNO: agus, REQUEST: 'HAPUS' });
      assert.equal(r.statusCode, 303);
      p = await b.open(`${env.base}/9`);
      assert.doesNotMatch(p.body.slice(p.body.indexOf('id="daftar"'), p.body.indexOf('id="ajukan"')), /Agus Prasetyo/);

      r = await submit(b, { REQUEST: 'AJUKAN' });
      assert.equal(r.statusCode, 303, (/r-field__error[^>]*>([^<]*)/.exec(r.body)?.[1] ?? r.body.slice(0, 300)));
      const saved = (await env.pool.query(`select empno::text, persen::float8, gaji_baru::float8, diajukan_oleh from ${env.schema}.usulan_gaji`)).rows;
      assert.deepEqual(saved, [{ empno: dewi, persen: 5, gaji_baru: 9345000, diajukan_oleh: 'iwan' }]);
      p = await b.open(`${env.base}/9`);
      assert.match(p.body, /Usulan gaji diajukan\./);
      assert.match(p.body.slice(p.body.indexOf('id="diajukan"')), /Dewi Lestari/);
      assert.match(p.body.slice(p.body.indexOf('id="daftar"'), p.body.indexOf('id="ajukan"')), /Belum ada usulan\./);
      r = await submit(b, { REQUEST: 'AJUKAN' });
      assert.equal(r.statusCode, 422);
      assert.match(r.body, /Daftar usulan masih kosong\./);
   });

   test('logging out removes the list; the page is for the HR team only', async () => {
      const { b, id } = await newSession('iwan');
      await submit(b, { P9_EMPNO: await empno('Maria Ulfa'), P9_PERSEN: '3', REQUEST: 'TAMBAH' });
      assert.equal((await env.pool.query('select count(*)::int as n from rpx.collection_members where session_id = $1', [id])).rows[0].n, 1);
      const p = await b.open(`${env.base}/9`);
      await b.post(`${env.base}/logout`, { __csrf: field(p.body, '__csrf')! });
      assert.equal((await env.pool.query('select count(*)::int as n from rpx.collections where session_id = $1', [id])).rows[0].n, 0);
      const tamu = await newSession('tamu');
      assert.equal((await tamu.b.open(`${env.base}/9`)).statusCode, 403);
   });

   test('the developer toolbar Session page lists the collections of the session', async () => {
      const b = new Browser(env);
      const lp = await b.get('/builder/login');
      await b.post('/builder/login', { __csrf: field(lp.body, '__csrf') ?? '', workspace: env.ws, username: 'admin', password: 'rahasia-123', return: '/builder' });
      await b.get('/builder');
      await b.login('iwan');
      let s = await b.get(`${env.base}/9/dev/session`);
      assert.equal(s.statusCode, 200);
      assert.match(s.body, /Sesi ini belum punya collection\./);
      const p = await b.open(`${env.base}/9`);
      await b.post(`${env.base}/9`, { ...formFields(p.body), P9_EMPNO: await empno('Rina Kartikasari'), P9_PERSEN: '4', REQUEST: 'TAMBAH' });
      s = await b.get(`${env.base}/9/dev/session`);
      assert.match(s.body, /<code>USULAN_GAJI<\/code> · 1 anggota/);
      assert.match(s.body, /&quot;nama&quot;: &quot;Rina Kartikasari&quot;/);
   });
});
