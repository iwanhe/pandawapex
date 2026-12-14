import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSpec, SpecError } from '../src/spec/import.ts';
import { exportSpec } from '../src/spec/export.ts';
import { Browser, field, setup, type Env } from './helpers.ts';

// A2 sesi 3: master-detail. A detail interactive grid shows the rows of the row selected in its master grid on the
// same page (padanan APEX "Master Detail": detail region with a Master Region and Master Column). The selection is
// one of the rows the master shows (else its first row), kept in the session; new detail rows belong to it, and a
// save may only touch rows of that master row. emp page 7: departemen (master) -> karyawan (detail grid_tim).

const problems = (text: string) => {
   try { parseSpec(text); } catch (e) { if (e instanceof SpecError) return e.problems.join('\n'); throw e; }
   return '';
};
const spec = (regions: string) => `
app: emp
name: Uji master-detail
parsing_schema: demo_app
pages:
  - page: 1
    name: Satu
    regions:
${regions}
`;
const MASTER = `      - static_id: m
        type: interactive_grid
        source: { table: departemen }
        columns:
          - { name: DEPTNO, is_pk: true }
          - { name: NAMA }`;
const detail = (master: string, extra = '') => `      - static_id: d
        type: interactive_grid
        source: { table: karyawan }
        master: ${master}
        columns:
          - { name: EMPNO, is_pk: true }
          - { name: DEPTNO }
          - { name: NAMA }${extra}`;

describe('master-detail grids: spec checks', () => {
   test('valid: a detail grid names its master and the column holding the master key (any case)', () => {
      assert.equal(problems(spec(`${MASTER}\n${detail('{ region: m, column: deptno }')}`)), '');
   });
   const cases: [string, string, RegExp][] = [
      ['master on a report', `${MASTER}\n      - { static_id: r, type: classic_report, source: { sql: "select 1 as a" }, master: { region: m, column: A } }`, /master only applies to interactive_grid/],
      ['its own master', `${MASTER}\n${detail('{ region: d, column: DEPTNO }')}`, /cannot be its own master/],
      ['a region not on the page', `${MASTER}\n${detail('{ region: x, column: DEPTNO }')}`, /region "x" is not on this page/],
      ['a master that is not a grid', `      - { static_id: m, type: static, source: { html: x } }\n${detail('{ region: m, column: DEPTNO }')}`, /region "m" is not an interactive_grid/],
      ['a column the detail does not have', `${MASTER}\n${detail('{ region: m, column: LOKASI }')}`, /column "LOKASI" is not a column of this grid/],
      ['the detail key as link', `${MASTER}\n${detail('{ region: m, column: EMPNO }')}`, /is this grid's primary key/],
      ['no column', `${MASTER}\n${detail('{ region: m }')}`, /must have required property 'column'/],
      ['a master with two key columns', MASTER.replace('- { name: NAMA }', '- { name: NAMA, is_pk: true }') + `\n${detail('{ region: m, column: DEPTNO }')}`, /needs exactly one is_pk column/],
      ['a loop of masters', `${MASTER}\n        master: { region: d, column: NAMA }\n${detail('{ region: m, column: DEPTNO }')}`, /masters form a loop/],
   ];
   for (const [name, regions, re] of cases) test(`rejected: ${name}`, () => assert.match(problems(spec(regions)), re));
});

type Row = { pk: string; rv: string; selected: boolean; html: string };
const rowsOf = (body: string): Row[] => [...body.matchAll(/<tr data-row data-pk="([^"]+)" data-rv="([^"]+)"( class="r-grid__row--selected")?>([\s\S]*?)<\/tr>/g)]
   .map(m => ({ pk: m[1].replace(/&quot;/g, '"'), rv: m[2], selected: !!m[3], html: m[4] }));
const cell = (row: Row, col: string) => new RegExp(`<td data-col="${col}" data-value="([^"]*)"`).exec(row.html)?.[1];
/** the HTML of one grid (from its root to the next grid or the end) */
const gridHtml = (body: string, sid: string) => {
   const at = body.indexOf(`data-grid="${sid}"`);
   assert.ok(at >= 0, `grid ${sid} is on the page`);
   const next = body.indexOf('data-grid="', at + 20);
   return body.slice(at, next < 0 ? undefined : next);
};
const metaOf = (html: string) => {
   const m = /<script type="application\/json" data-grid-meta>([^<]*)<\/script>/.exec(html);
   return m ? JSON.parse(m[1]) : null;
};
const names = (html: string) => rowsOf(html).map(r => cell(r, 'NAMA'));

describe('master-detail grids: emp page 7', () => {
   let env: Env;
   before(async () => { env = await setup(); });
   after(async () => { await env?.close(); });
   const db = async (sql: string, params: unknown[] = []) => (await env.pool.query(sql.replaceAll('demo_app', env.schema), params)).rows;
   const dept = async (nama: string) => String((await db('select deptno from demo_app.departemen where nama = $1', [nama]))[0].deptno);
   async function open(b: Browser, query = '') {
      const p = await b.open(`${env.base}/7${query}`);
      assert.equal(p.statusCode, 200);
      return { body: p.body, csrf: field(p.body, '__csrf')!, master: gridHtml(p.body, 'grid_departemen'), detail: gridHtml(p.body, 'grid_tim') };
   }
   const save = (b: Browser, csrf: string, sid: string, payload: Record<string, unknown>) => env.app.inject({
      method: 'POST', url: `${env.base}/7/region/${sid}/grid`, payload: { __csrf: csrf, ...payload },
      headers: { cookie: [...b.cookies].map(([k, v]) => `${k}=${v}`).join('; '), 'content-type': 'application/json' },
   });
   const login = async (user = 'iwan') => { const b = new Browser(env); await b.login(user); return b; };

   test('first view: the first master row is selected and the detail shows its rows only', async () => {
      const b = await login();
      const p = await open(b);
      const m = rowsOf(p.master);
      assert.deepEqual(m.map(r => cell(r, 'NAMA')), ['Gudang Bahan Baku', 'Keuangan', 'Produksi', 'Teknologi Informasi']);
      assert.deepEqual(m.map(r => r.selected), [true, false, false, false]);
      // every master row links to its details; the selected one says so
      assert.equal((p.master.match(/class="r-grid__detail"><a /g) ?? []).length, 4);
      assert.match(p.master, /grid_departemen__sel=\d+#grid_tim" data-grid-nav aria-current="true">/);
      assert.match(p.master, /<span class="r-sr-only"> untuk Gudang Bahan Baku<\/span>/);
      assert.deepEqual(names(p.detail), ['Agus Prasetyo', 'Sri Wahyuni']);
      assert.match(p.detail, /data-grid-master="grid_departemen"/);
      assert.match(p.detail, /data-grid-context>Departemen: <strong>Gudang Bahan Baku<\/strong>/);
      // the link column is filled from the master: not offered for editing
      const meta = metaOf(p.detail);
      assert.equal(meta.master, await dept('Gudang Bahan Baku'));
      assert.ok(!meta.columns.some((c: { name: string }) => c.name === 'DEPTNO'), 'hidden link column is not in the grid');
   });

   test('picking a master row shows its rows and is remembered; a key that is not shown falls back to the first row', async () => {
      const b = await login();
      const keu = await dept('Keuangan');
      let p = await open(b, `?grid_departemen__sel=${keu}`);
      assert.deepEqual(names(p.detail), ['Maria Ulfa', 'Rina Kartikasari']);
      assert.ok(rowsOf(p.master).find(r => cell(r, 'NAMA') === 'Keuangan')!.selected);
      p = await open(b);
      assert.deepEqual(names(p.detail), ['Maria Ulfa', 'Rina Kartikasari'], 'remembered in the session');
      // a key the master does not show (unknown, or filtered out by its search) is not used
      p = await open(b, '?grid_departemen__sel=99999');
      assert.deepEqual(names(p.detail), ['Maria Ulfa', 'Rina Kartikasari'], 'unknown key ignored');
      p = await open(b, '?grid_departemen__q=Produksi');
      assert.deepEqual(rowsOf(p.master).map(r => cell(r, 'NAMA')), ['Produksi']);
      assert.deepEqual(names(p.detail), ['Bambang Sutrisno', 'Dewi Lestari'], 'the first row shown');
      // another session has its own selection
      const other = await login('staf');
      assert.deepEqual(names((await open(other)).detail), ['Agus Prasetyo', 'Sri Wahyuni']);
   });

   test('a new detail row belongs to the selected master row; the link column cannot be sent', async () => {
      const b = await login();
      const prod = await dept('Produksi');
      const p = await open(b, `?grid_departemen__q=&grid_departemen__sel=${prod}`);
      const ins = { id: 'n1', op: 'insert', values: { NAMA: 'Anggota Produksi', GAJI: '5000000', TGL_MASUK: '2026-02-02' } };
      const ok = await save(b, p.csrf, 'grid_tim', { master: prod, changes: [ins] });
      assert.equal(ok.statusCode, 200, ok.body);
      assert.deepEqual((await db(`select deptno::text from demo_app.karyawan where nama = 'Anggota Produksi'`)).map(r => r.deptno), [prod]);
      const sent = await save(b, p.csrf, 'grid_tim', { master: prod, changes: [{ ...ins, values: { ...ins.values, NAMA: 'Lain', DEPTNO: '1' } }] });
      assert.equal(sent.statusCode, 400);
      assert.match(JSON.parse(sent.body).error, /Kolom DEPTNO tidak bisa diubah/);
      const none = await save(b, p.csrf, 'grid_tim', { changes: [ins] });
      assert.equal(none.statusCode, 400);
      assert.match(JSON.parse(none.body).error, /Pilih baris induknya/);
      const gone = await save(b, p.csrf, 'grid_tim', { master: '99999', changes: [ins] });
      assert.equal(gone.statusCode, 409);
      assert.match(JSON.parse(gone.body).error, /Departemen yang dipilih sudah tidak ada/);
   });

   test('rows of another master row cannot be changed or deleted through this one (409, nothing saved)', async () => {
      const b = await login();
      const gudang = await dept('Gudang Bahan Baku'), keu = await dept('Keuangan');
      const p = await open(b, `?grid_departemen__q=&grid_departemen__sel=${gudang}`);
      const sri = rowsOf(p.detail).find(r => cell(r, 'NAMA') === 'Sri Wahyuni')!;
      const agus = rowsOf(p.detail).find(r => cell(r, 'NAMA') === 'Agus Prasetyo')!;
      // a valid token of a Gudang row, sent as if Keuangan were selected
      const r = await save(b, p.csrf, 'grid_tim', { master: keu, changes: [
         { id: sri.pk, op: 'update', pk: sri.pk, rv: sri.rv, values: { JABATAN: 'Pindah diam-diam' } },
         { id: agus.pk, op: 'delete', pk: agus.pk, rv: agus.rv },
      ] });
      assert.equal(r.statusCode, 409, r.body);
      assert.deepEqual(JSON.parse(r.body).problems.map((x: { message: string }) => x.message),
         ['Baris ini bukan milik baris induk yang dipilih. Muat ulang grid.', 'Baris ini bukan milik baris induk yang dipilih. Muat ulang grid.']);
      assert.equal((await db(`select jabatan from demo_app.karyawan where nama = 'Sri Wahyuni'`))[0].jabatan, 'Kepala Gudang');
      assert.equal((await db(`select count(*)::int as n from demo_app.karyawan where nama = 'Agus Prasetyo'`))[0].n, 1);
      // through its own master the same change is fine
      const ok = await save(b, p.csrf, 'grid_tim', { master: gudang, changes: [{ id: sri.pk, op: 'update', pk: sri.pk, rv: sri.rv, values: { JABATAN: 'Kepala Gudang Utama' } }] });
      assert.equal(ok.statusCode, 200, ok.body);
   });

   test('the master grid saves like any grid, with its own validation; staf may not delete there either', async () => {
      const iwan = await login();
      const p = await open(iwan, '?grid_departemen__q=');
      const dup = await save(iwan, p.csrf, 'grid_departemen', { changes: [{ id: 'n1', op: 'insert', values: { NAMA: 'keuangan', LOKASI: 'Semarang' } }] });
      assert.equal(dup.statusCode, 422);
      assert.match(dup.body, /Nama departemen ini sudah dipakai/);
      const ok = await save(iwan, p.csrf, 'grid_departemen', { changes: [{ id: 'n1', op: 'insert', values: { NAMA: 'Pemasaran', LOKASI: 'Semarang' } }] });
      assert.equal(ok.statusCode, 200, ok.body);
      // a new master row has no detail rows yet: the detail says so and can take new rows
      const pem = await dept('Pemasaran');
      const q = await open(iwan, `?grid_departemen__sel=${pem}`);
      assert.deepEqual(names(q.detail), []);
      assert.match(q.detail, /Belum ada data\./);
      assert.equal(metaOf(q.detail).master, pem);
      const staf = await login('staf');
      const s = await open(staf);
      assert.deepEqual(metaOf(s.master).ops, { insert: true, update: true, delete: false });
      const row = rowsOf(s.master).find(r => cell(r, 'NAMA') === 'Pemasaran')!;
      const del = await save(staf, s.csrf, 'grid_departemen', { changes: [{ id: row.pk, op: 'delete', pk: row.pk, rv: row.rv }] });
      assert.equal(del.statusCode, 403);
   });

   test('a department name is shown escaped in the detail heading and the links', async () => {
      await db(`insert into demo_app.departemen (nama, lokasi) values ('<img src=x onerror=alert(1)>', 'Kudus')`);
      const b = await login();
      const id = (await db(`select deptno from demo_app.departemen where nama like '<img%'`))[0].deptno;
      const p = await open(b, `?grid_departemen__q=&grid_departemen__sel=${id}`);
      assert.ok(!p.body.includes('<img src=x'), 'no raw markup from data');
      assert.match(p.detail, /<strong>&lt;img src=x onerror=alert\(1\)&gt;<\/strong>/);
   });

   test('export keeps master', async () => {
      const s = await exportSpec(env.pool, env.ws, 'emp');
      const p7 = s.pages.find(p => p.page === 7)!;
      assert.deepEqual(p7.regions!.map(r => [r.static_id, r.master]), [['grid_departemen', undefined], ['grid_tim', { region: 'grid_departemen', column: 'DEPTNO' }]]);
   });
});

describe('master-detail grids: selection edge cases', () => {
   let env: Env;
   const SPEC = `
app: emp
name: Uji master-detail
parsing_schema: demo_app
authorization:
  - { name: admin, type: group_member, source: SDM_ADMIN }
pages:
  - page: 1
    name: Satu
    regions:
      - static_id: m
        title: Bagian
        type: interactive_grid
        page_size: 2
        sort: { column: NAMA, dir: asc }
        source: { table: departemen }
        authorization: admin
        columns:
          - { name: DEPTNO, is_pk: true }
          - { name: NAMA }
      - static_id: d
        title: Orang
        type: interactive_grid
        page_size: 1
        sort: { column: NAMA, dir: asc }
        source: { table: karyawan }
        master: { region: m, column: DEPTNO }
        columns:
          - { name: EMPNO, is_pk: true }
          - { name: DEPTNO }
          - { name: NAMA }
  - page: 2
    name: Dua
    regions:
      - static_id: m
        title: Bagian
        type: interactive_grid
        page_size: 2
        sort: { column: NAMA, dir: asc }
        source: { table: departemen }
        columns:
          - { name: DEPTNO, is_pk: true }
          - { name: NAMA }
      - static_id: d
        title: Orang
        type: interactive_grid
        page_size: 5
        sort: { column: NAMA, dir: asc }
        source: { table: karyawan }
        master: { region: m, column: DEPTNO }
        columns:
          - { name: EMPNO, is_pk: true }
          - { name: DEPTNO }
          - { name: NAMA }
`;
   before(async () => { env = await setup(SPEC); });
   after(async () => { await env?.close(); });
   const save = (b: Browser, csrf: string, payload: Record<string, unknown>) => env.app.inject({
      method: 'POST', url: `${env.base}/1/region/d/grid`, payload: { __csrf: csrf, ...payload },
      headers: { cookie: [...b.cookies].map(([k, v]) => `${k}=${v}`).join('; '), 'content-type': 'application/json' },
   });

   test('the detail goes back to its first page when another master row is picked', async () => {
      const b = new Browser(env);
      await b.login();
      let p = await b.open(`${env.base}/1?d__p=2`);
      assert.deepEqual(names(gridHtml(p.body, 'd')), ['Sri Wahyuni'], 'page 2 of Gudang');
      const keu = (await env.pool.query(`select deptno from ${env.schema}.departemen where nama = 'Keuangan'`)).rows[0].deptno;
      p = await b.open(`${env.base}/1?m__sel=${keu}`);
      assert.deepEqual(names(gridHtml(p.body, 'd')), ['Maria Ulfa'], 'page 1 of Keuangan');
      // the detail link column is shown, not edited
      assert.ok(!metaOf(gridHtml(p.body, 'd')).columns.find((c: { name: string }) => c.name === 'DEPTNO').edit);
   });

   test('the same static ids on another page keep their own selection, search and page (state per page)', async () => {
      const b = new Browser(env);
      await b.login();
      const keu = (await env.pool.query(`select deptno from ${env.schema}.departemen where nama = 'Keuangan'`)).rows[0].deptno;
      await b.open(`${env.base}/1?m__sel=${keu}`);
      await b.open(`${env.base}/1?d__q=Rina`);
      let p = await b.open(`${env.base}/2`);
      assert.deepEqual(rowsOf(gridHtml(p.body, 'm')).map(r => r.selected), [true, false], 'page 2 starts at its first row');
      assert.deepEqual(names(gridHtml(p.body, 'd')), ['Agus Prasetyo', 'Sri Wahyuni'], 'not the search of page 1');
      p = await b.open(`${env.base}/1`);
      assert.deepEqual(names(gridHtml(p.body, 'd')), ['Rina Kartikasari'], 'page 1 kept its selection and search');
   });

   test('a user who may not see the master gets no detail rows and cannot save details', async () => {
      const b = new Browser(env);
      await b.login('staf');
      const p = await b.open(`${env.base}/1`);
      assert.ok(!p.body.includes('data-grid="m"'), 'master hidden');
      const d = gridHtml(p.body, 'd');
      assert.deepEqual(names(d), []);
      assert.match(d, /Belum ada baris yang dipilih\./);
      assert.equal(metaOf(d), null, 'not editable');
      assert.ok(!d.includes('data-grid-master'), 'the hidden master is not named');
      const keu = (await env.pool.query(`select deptno::text from ${env.schema}.departemen where nama = 'Keuangan'`)).rows[0].deptno;
      const r = await save(b, field(p.body, '__csrf')!, { master: keu, changes: [{ id: 'n1', op: 'insert', values: { NAMA: 'Coba' } }] });
      assert.equal(r.statusCode, 403);
      assert.equal((await env.pool.query(`select count(*)::int as n from ${env.schema}.karyawan where nama = 'Coba'`)).rows[0].n, 0);
   });

   test('an empty master: the detail asks to pick a master row and offers no editing', async () => {
      await env.pool.query(`update ${env.schema}.karyawan set deptno = null; delete from ${env.schema}.jabatan; delete from ${env.schema}.departemen`);
      const b = new Browser(env);
      await b.login();
      const p = await b.open(`${env.base}/1`);
      const d = gridHtml(p.body, 'd');
      assert.match(d, /Pilih baris di Bagian untuk melihat Orang\./);
      assert.equal(metaOf(d), null);
   });
});
