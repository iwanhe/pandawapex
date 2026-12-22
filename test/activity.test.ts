import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { addDeveloper, createWorkspace } from '../src/cli/commands.ts';
import { activityDays, sessionHash } from '../src/engine/activity.ts';
import { purgeSessions } from '../src/engine/maintenance.ts';
import { Browser, field, formFields, links, setup, type Env } from './helpers.ts';

// Activity log: every request of every application user, seen by developers in the builder (Aplikasi > Aktivitas).
const PW = 'rahasia-dev-123';
let env: Env;
before(async () => {
   env = await setup();
   await addDeveloper(env.pool, env.ws, 'admin', PW);
});
after(async () => { await env?.close(); });

async function devLogin(ws = env.ws) {
   const b = new Browser(env);
   const page = await b.get('/builder/login');
   await b.post('/builder/login', { __csrf: field(page.body, '__csrf')!, workspace: ws, username: 'admin', password: PW, return: '/builder' });
   return b;
}
const rows = async () => (await env.pool.query(
   `select l.page_no, l.kind, l.request, l.username, l.session_hash, l.status, l.elapsed_ms::float8 as ms, l.error
      from rpx.activity_log l join rpx.applications a on a.id = l.app_id where a.alias = 'emp' order by l.id`)).rows;

describe('activity log', () => {
   test('every request is recorded: page, kind, user, status, duration; failures say why; item values never', async () => {
      await env.pool.query('delete from rpx.activity_log');
      const b = new Browser(env);
      await b.login('iwan');
      const list = await b.open(`${env.base}/1`);
      await b.open(`${env.base}/1?daftar__sort=NAMA&daftar__dir=desc`);
      const form = await b.open(links(list.body)[0]!);
      const bad = await b.post(`${env.base}/2`, { ...formFields(form.body), P2_NAMA: '', P2_JABATAN: 'Rahasia-Jabatan-XYZ', REQUEST: 'SIMPAN' });
      assert.equal(bad.statusCode, 422);
      const csv = await b.open(`${env.base}/1/region/daftar/download?format=csv`);
      assert.equal(csv.statusCode, 200);
      const tamu = new Browser(env);
      await tamu.login('tamu');
      const denied = await tamu.open(`${env.base}/6`);
      assert.equal(denied.statusCode, 403);

      const r = await rows();
      const kinds = r.map(x => `${x.page_no} ${x.kind} ${x.status}${x.request ? ` ${x.request}` : ''} ${x.username}`);
      assert.ok(kinds.includes('1 show 200 iwan'), kinds.join('\n'));
      assert.ok(kinds.includes('1 show 200 perintah laporan iwan'), 'a report command is told apart');
      assert.ok(kinds.includes('2 show 200 iwan'));
      assert.ok(kinds.includes('2 accept 422 SIMPAN iwan'));
      assert.ok(kinds.includes('1 download 200 daftar csv iwan'));
      assert.ok(kinds.some(k => /^6 show 403 tamu$/.test(k)), kinds.join('\n'));
      assert.equal(r.find(x => x.kind === 'accept')!.error, 'Isian ditolak validasi');
      assert.match(r.find(x => x.status === 403)!.error, /^Akses ditolak: /);
      assert.ok(r.every(x => x.ms >= 0));
      assert.ok(r.every(x => /^[0-9a-f]{16}$/.test(x.session_hash ?? '')), 'the session is a short hash, never its id');
      const sids = (await env.pool.query('select id from rpx.sessions')).rows.map(x => x.id as string);
      assert.ok(r.every(x => !sids.includes(x.session_hash)));
      assert.ok(sids.some(id => r.some(x => x.session_hash === sessionHash(id))));
      assert.doesNotMatch(JSON.stringify(r), /Rahasia-Jabatan-XYZ/, 'what users type is not recorded');
   });

   test('the builder shows a summary, per page, per user and the latest requests; filters by page, user and failures', async () => {
      const d = await devLogin();
      const home = await d.get('/builder/apps/emp');
      assert.match(home.body, /href="\/builder\/apps\/emp\/activity"/);
      const p = await d.get('/builder/apps/emp/activity');
      assert.equal(p.statusCode, 200, p.body.slice(0, 500));
      assert.match(p.body, /<h1[^>]*>Aktivitas<\/h1>/);
      const stat = (label: string) => /<p class="r-stat">([^<]+)<\/p>/.exec(p.body.slice(p.body.indexOf(`<span>${label}</span>`)))?.[1];
      const total = (await rows()).length;
      assert.equal(stat('Permintaan'), String(total));
      assert.equal(stat('Pengguna'), '2');
      assert.equal(stat('Gagal'), '2');
      assert.match(p.body, /<a class="r-cell-link" href="\/builder\/apps\/emp\/activity\?halaman=1">1 · Karyawan<\/a>/);
      assert.match(p.body, /<a class="r-cell-link" href="\/builder\/apps\/emp\/activity\?pengguna=tamu">tamu<\/a>/);
      assert.match(p.body, /<span class="r-badge r-badge--warning">422<\/span>/);
      assert.match(p.body, /Isian ditolak validasi/);
      const byPage = await d.get('/builder/apps/emp/activity?halaman=2');
      assert.doesNotMatch(byPage.body.slice(byPage.body.indexOf('id="act-recent"')), /<td class="r-num">1<\/td>/, 'only page 2');
      assert.match(byPage.body, /<option value="2" selected>2 · Form karyawan<\/option>/);
      const failed = await d.get('/builder/apps/emp/activity?gagal=1');
      const recent = failed.body.slice(failed.body.indexOf('id="act-recent"'));
      assert.equal((recent.match(/<tr><td>/g) ?? []).length, 2);
      const user = await d.get('/builder/apps/emp/activity?pengguna=tamu&periode=24j');
      assert.match(user.body, /<option value="24j" selected>/);
      assert.doesNotMatch(user.body.slice(user.body.indexOf('id="act-recent"')), /<td>iwan<\/td>/);
   });

   test('only developers of the workspace see it; a bad filter falls back; nothing yet is said plainly', async () => {
      const anon = new Browser(env);
      const r = await anon.get('/builder/apps/emp/activity');
      assert.equal(r.statusCode, 303);
      await createWorkspace(env.pool, 'lainakt', ['lainakt_app']);
      await addDeveloper(env.pool, 'lainakt', 'admin', PW);
      const other = await devLogin('lainakt');
      assert.equal((await other.get('/builder/apps/emp/activity')).statusCode, 404);
      const d = await devLogin();
      const odd = await d.get('/builder/apps/emp/activity?periode=x&halaman=abc&p=-3&pengguna=%3Cb%3E');
      assert.equal(odd.statusCode, 200);
      assert.match(odd.body, /<option value="7h" selected>/);
      assert.match(odd.body, /Belum ada aktivitas/);
      assert.match(odd.body, /value="&lt;b&gt;"/);
   });

   test('old activity is purged after RPX_ACTIVITY_DAYS; 0 records nothing', async () => {
      await env.pool.query(`update rpx.activity_log set at = now() - interval '31 days' where id = (select min(id) from rpx.activity_log)`);
      const before = (await rows()).length;
      const r = await purgeSessions(env.pool);
      assert.equal(r!.activity, 1);
      assert.equal((await rows()).length, before - 1);
      assert.equal(activityDays(undefined), 30);
      assert.equal(activityDays('7'), 7);
      assert.equal(activityDays('x'), 30);
      assert.equal(activityDays('0'), 0);
      const prev = process.env.RPX_ACTIVITY_DAYS;
      process.env.RPX_ACTIVITY_DAYS = '0';
      try {
         const b = new Browser(env);
         await b.login('iwan');
         const n = (await rows()).length;
         await b.open(`${env.base}/1`);
         assert.equal((await rows()).length, n);
      } finally {
         if (prev === undefined) delete process.env.RPX_ACTIVITY_DAYS; else process.env.RPX_ACTIVITY_DAYS = prev;
      }
   });
});

describe('activity log: unexpected errors', () => {
   test('an unexpected error gets one reference code, shared by the activity log and the error page', async () => {
      const { errorText, refOf } = await import('../src/engine/server.ts');
      const { HttpError } = await import('../src/engine/runtime.ts');
      const e = new Error('relation "x" does not exist');
      const text = errorText(e);
      const ref = /kode ([0-9a-f]{8})/.exec(text)![1];
      assert.equal(refOf(e), ref, 'the error page asks for the same code');
      assert.match(text, /^Kesalahan tak terduga \(kode [0-9a-f]{8}\): relation "x" does not exist$/);
      assert.equal(errorText(new HttpError(404, 'Halaman tidak ditemukan', 'Tidak ada.')), 'Halaman tidak ditemukan: Tidak ada.');
   });
});
