import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSpec, SpecError } from '../src/spec/import.ts';
import { Browser, field, setup, type Env } from './helpers.ts';

// Paket C PR #58: the Actions of an interactive grid, as an interactive report has them (padanan APEX "Actions menu"
// of an Interactive Grid): Filter, Kolom, Total, Laporan (saved reports), CSV and Excel. emp page 6 (grid_karyawan,
// 7 rows) and page 7 (grid_departemen -> grid_tim).

const problems = (text: string) => {
   try { parseSpec(text); } catch (e) { if (e instanceof SpecError) return e.problems.join('\n'); throw e; }
   return '';
};
const spec = (region: string) => `
app: emp
name: Uji grid
parsing_schema: demo_app
pages:
  - page: 1
    name: Satu
    regions:
${region}
`;

type Row = { pk: string; html: string };
const rowsOf = (body: string): Row[] => [...body.matchAll(/<tr data-row data-pk="([^"]+)"[^>]*>([\s\S]*?)<\/tr>/g)].map(m => ({ pk: m[1], html: m[2] }));
const cell = (row: Row, col: string) => new RegExp(`<td data-col="${col}" data-value="([^"]*)"`).exec(row.html)?.[1];
const gridHtml = (body: string, sid: string) => {
   const at = body.indexOf(`data-grid="${sid}"`);
   assert.ok(at >= 0, `grid ${sid} is on the page`);
   const next = body.indexOf('data-grid="', at + 20);
   return body.slice(at, next < 0 ? undefined : next);
};
const names = (html: string) => rowsOf(html).map(r => cell(r, 'NAMA'));
const heads = (html: string) => [...html.matchAll(/data-col-head="([^"]+)"/g)].map(m => m[1]);
const metaCols = (html: string) => {
   const m = /<script type="application\/json" data-grid-meta>([^<]*)<\/script>/.exec(html);
   return (JSON.parse(m![1]).columns as { name: string }[]).map(c => c.name);
};
const ALL = ['Agus Prasetyo', 'Bambang Sutrisno', 'Dewi Lestari', 'Maria Ulfa', 'Rina Kartikasari', 'Sri Wahyuni', 'Yusuf Hidayat'];

describe('grid actions: spec', () => {
   const grid = (extra: string) => `      - static_id: g
        type: interactive_grid
        source: { table: karyawan }
        columns:
          - { name: EMPNO, is_pk: true }
          - { name: NAMA }${extra}`;
   test('saved_reports is allowed on an interactive grid', () => {
      assert.equal(problems(spec(grid('\n        saved_reports: { private: true, public: false }'))), '');
   });
   test('still rejected on other regions', () => {
      assert.match(problems(spec(`      - { static_id: r, type: classic_report, source: { sql: "select 1 as a" }, saved_reports: { private: true } }`)),
         /saved_reports only apply to interactive_report and interactive_grid/);
   });
});

describe('grid actions: emp page 6', () => {
   let env: Env;
   before(async () => { env = await setup(); });
   after(async () => { await env?.close(); });
   const url = (q = '') => `${env.base}/6${q}`;
   async function user(name = 'iwan') {
      const b = new Browser(env);
      await b.login(name);
      await b.open(url('?grid_karyawan__reset=1'));
      return b;
   }
   const grid = async (b: Browser, q = '') => {
      const p = await b.open(url(q));
      assert.equal(p.statusCode, 200);
      return { body: p.body, g: gridHtml(p.body, 'grid_karyawan') };
   };

   test('the toolbar offers Filter, Kolom, Total, Laporan and the downloads; a list-of-values column is not filtered', async () => {
      const b = await user();
      const { body, g } = await grid(b);
      for (const label of ['Filter', 'Kolom', 'Total', 'Laporan']) assert.match(g, new RegExp(`<summary class="r-btn"[^>]*>[\\s\\S]*?${label}</summary>`), label);
      assert.match(g, /href="[^"]*\/6\/region\/grid_karyawan\/download\?format=csv" download>/);
      assert.match(g, /\/download\?format=xlsx" download>/);
      // Filter: the shown columns, but not Departemen (its cells show names, the column holds numbers)
      const opts = [.../<select class="r-input" id="ir-grid_karyawan-f-c"[^>]*>([\s\S]*?)<\/select>/.exec(g)![1].matchAll(/value="([^"]+)"/g)].map(m => m[1]);
      assert.deepEqual(opts, ['EMPNO', 'NAMA', 'JABATAN', 'TGL_MASUK', 'GAJI', 'AKTIF']);
      // every toolbar form asks about unsaved changes before it reloads the page
      for (const id of ['grid-grid_karyawan-q', 'ir-grid_karyawan-f', 'ir-grid_karyawan-agg', 'ir-grid_karyawan-k']) {
         assert.match(body, new RegExp(`<form id="${id}"[^>]*data-grid-form`), id);
      }
      assert.doesNotMatch(g, /class="r-chips"/, 'nothing applied yet');
   });

   test('a filter keeps the matching rows; its chip removes it; Atur ulang clears everything', async () => {
      const b = await user();
      let { g } = await grid(b, '?grid_karyawan__fc=GAJI&grid_karyawan__fo=ge&grid_karyawan__fv=10000000');
      assert.deepEqual(names(g), ['Bambang Sutrisno', 'Sri Wahyuni', 'Yusuf Hidayat']);
      assert.match(g, /<span class="r-chip">Gaji pokok \(Rp\) ≥ 10\.000\.000 <a href="[^"]*grid_karyawan__rf=0#grid_karyawan" data-grid-nav aria-label="Hapus filter/);
      assert.match(g, /grid_karyawan__reset=1#grid_karyawan" data-grid-nav>Atur ulang</);
      ({ g } = await grid(b, '?grid_karyawan__fc=NAMA&grid_karyawan__fo=contains&grid_karyawan__fv=y'));
      assert.deepEqual(names(g), ['Sri Wahyuni', 'Yusuf Hidayat'], 'two filters, both apply');
      ({ g } = await grid(b, '?grid_karyawan__rf=0'));
      assert.deepEqual(names(g), ['Agus Prasetyo', 'Sri Wahyuni', 'Yusuf Hidayat']);
      ({ g } = await grid(b, '?grid_karyawan__fc=GAJI&grid_karyawan__fo=gt&grid_karyawan__fv=99999999'));
      assert.match(g, /data-grid-empty>Tidak ada data yang cocok\./);
      ({ g } = await grid(b, '?grid_karyawan__reset=1'));
      assert.deepEqual(names(g), ALL);
   });

   test('a filter on the list-of-values column, typed into the URL, is dropped', async () => {
      const b = await user();
      const { g } = await grid(b, '?grid_karyawan__fc=DEPTNO&grid_karyawan__fo=eq&grid_karyawan__fv=1');
      assert.deepEqual(names(g), ALL);
      assert.doesNotMatch(g, /class="r-chips"/);
   });

   test('Kolom hides optional columns from the table and the editor; the key and required columns always stay', async () => {
      const b = await user();
      let { g } = await grid(b);
      // the key and required columns are ticked, disabled and still sent
      assert.match(g, /<input type="checkbox" checked disabled> <span>Nama \(selalu tampil\)<\/span><\/label><input type="hidden" name="grid_karyawan__col" value="NAMA"/);
      assert.match(g, /<input type="checkbox" name="grid_karyawan__col" value="JABATAN"/);
      ({ g } = await grid(b, '?grid_karyawan__cols=1&grid_karyawan__col=EMPNO&grid_karyawan__col=NAMA&grid_karyawan__col=TGL_MASUK&grid_karyawan__col=GAJI'));
      assert.deepEqual(heads(g), ['EMPNO', 'NAMA', 'TGL_MASUK', 'GAJI']);
      assert.deepEqual(metaCols(g), ['EMPNO', 'NAMA', 'TGL_MASUK', 'GAJI']);
      assert.ok(!/data-col="JABATAN"/.test(g), 'no hidden cells');
      assert.match(g, /<span class="r-chip">Kolom: 4 dari 7 <a href="[^"]*grid_karyawan__cols=all/);
      // a URL without a required column still keeps it
      ({ g } = await grid(b, '?grid_karyawan__cols=1&grid_karyawan__col=JABATAN'));
      assert.deepEqual(heads(g), ['EMPNO', 'NAMA', 'JABATAN', 'TGL_MASUK', 'GAJI']);
      ({ g } = await grid(b, '?grid_karyawan__cols=all'));
      assert.equal(heads(g).length, 7);
   });

   test('a new row with hidden columns gets their defaults', async () => {
      const b = await user();
      const p = await b.open(url('?grid_karyawan__cols=1&grid_karyawan__col=NAMA&grid_karyawan__col=TGL_MASUK&grid_karyawan__col=GAJI'));
      const r = await env.app.inject({
         method: 'POST', url: `${env.base}/6/region/grid_karyawan/grid`,
         payload: { __csrf: field(p.body, '__csrf'), changes: [{ id: 'n1', op: 'insert', values: { NAMA: 'Tanpa Jabatan', TGL_MASUK: '2026-03-01', GAJI: '5000000' } }] },
         headers: { cookie: [...b.cookies].map(([k, v]) => `${k}=${v}`).join('; '), 'content-type': 'application/json' },
      });
      assert.equal(r.statusCode, 200, r.body);
      const row = (await env.pool.query(`select jabatan, aktif from ${env.schema}.karyawan where nama = 'Tanpa Jabatan'`)).rows[0];
      assert.deepEqual(row, { jabatan: null, aktif: true });
      await env.pool.query(`delete from ${env.schema}.karyawan where nama = 'Tanpa Jabatan'`);
   });

   test('Total: the aggregates of every row kept, in a footer row; follows the filters; its chip removes it', async () => {
      const b = await user();
      let { g } = await grid(b, '?grid_karyawan__af=sum&grid_karyawan__ag=GAJI');
      assert.match(g, /<tfoot><tr class="r-table__agg"><th scope="row" class="r-num r-table__agg-cell"><span class="r-agg__row">Total<\/span><\/th>/);
      assert.match(g, /<td class="r-num r-table__agg-cell"><span class="r-agg"><span class="r-agg__fn">Jumlah<\/span> 69\.500\.000<\/span><\/td>/);
      ({ g } = await grid(b, '?grid_karyawan__af=count&grid_karyawan__ag=NAMA'));
      assert.match(g, /<span class="r-agg__fn">Banyaknya<\/span> 7</);
      ({ g } = await grid(b, '?grid_karyawan__fc=GAJI&grid_karyawan__fo=ge&grid_karyawan__fv=10000000'));
      assert.match(g, /<span class="r-agg__fn">Jumlah<\/span> 38\.000\.000</);
      assert.match(g, /<span class="r-agg__fn">Banyaknya<\/span> 3</);
      assert.match(g, /<span class="r-chip">Jumlah Gaji pokok \(Rp\) <a href="[^"]*grid_karyawan__ra=0/);
      ({ g } = await grid(b, '?grid_karyawan__reset=1'));
      assert.doesNotMatch(g, /<tfoot>/);
      // a list-of-values column is not offered, and one typed in is dropped
      assert.doesNotMatch(/<select class="r-input" id="ir-grid_karyawan-agg-c"[^>]*>([\s\S]*?)<\/select>/.exec(g)![1], /DEPTNO/);
      ({ g } = await grid(b, '?grid_karyawan__af=count&grid_karyawan__ag=DEPTNO'));
      assert.doesNotMatch(g, /<tfoot>/);
   });

   test('CSV: the rows and columns the grid shows, every page, Departemen by name', async () => {
      const b = await user();
      await b.open(url('?grid_karyawan__fc=GAJI&grid_karyawan__fo=ge&grid_karyawan__fv=10000000'));
      await b.open(url('?grid_karyawan__cols=1&grid_karyawan__col=NAMA&grid_karyawan__col=DEPTNO&grid_karyawan__col=TGL_MASUK&grid_karyawan__col=GAJI'));
      const r = await b.get(`${env.base}/6/region/grid_karyawan/download?format=csv`);
      assert.equal(r.statusCode, 200);
      assert.match(String(r.headers['content-disposition']), /attachment; filename="emp-grid_karyawan-\d{4}-\d{2}-\d{2}\.csv"/);
      const lines = r.body.replace(/^\uFEFF/, '').trim().split(/\r?\n/);
      assert.equal(lines[0], 'No.,Nama,Departemen,Tanggal masuk,Gaji pokok (Rp)');
      assert.equal(lines.length, 4);
      assert.match(lines[1]!, /^\d+,Bambang Sutrisno,Produksi,2012-11-19,11200000\.00$/);
      const x = await b.get(`${env.base}/6/region/grid_karyawan/download?format=xlsx`);
      assert.equal(x.statusCode, 200);
      assert.equal(x.rawPayload.subarray(0, 2).toString(), 'PK');
   });

   test('download needs the page: no sign-in goes to login, a user outside SDM is refused', async () => {
      const anon = new Browser(env);
      const r = await anon.get(`${env.base}/6/region/grid_karyawan/download?format=csv`);
      assert.equal(r.statusCode, 303);
      const tamu = new Browser(env);
      await tamu.login('tamu');
      assert.equal((await tamu.get(`${env.base}/6/region/grid_karyawan/download?format=csv`)).statusCode, 403);
   });

   test('a detail grid downloads the rows of the master row it shows', async () => {
      const b = await user();
      const keu = String((await env.pool.query(`select deptno from ${env.schema}.departemen where nama = 'Keuangan'`)).rows[0].deptno);
      await b.open(`${env.base}/7?grid_departemen__sel=${keu}`);
      const r = await b.get(`${env.base}/7/region/grid_tim/download?format=csv`);
      assert.equal(r.statusCode, 200);
      const lines = r.body.replace(/^\uFEFF/, '').trim().split(/\r?\n/);
      assert.deepEqual(lines.slice(1).map(l => l.split(',')[1]), ['Maria Ulfa', 'Rina Kartikasari']);
      assert.ok(!lines[0]!.includes('Departemen'), 'the hidden link column is not downloaded');
   });

   test('saved reports: a private report keeps filters, columns and totals; reset goes back; a public one needs admin_sdm', async () => {
      const b = await user();
      await b.open(url('?grid_karyawan__fc=GAJI&grid_karyawan__fo=ge&grid_karyawan__fv=10000000'));
      await b.open(url('?grid_karyawan__af=sum&grid_karyawan__ag=GAJI'));
      let p = await b.open(url());
      const post = (form: Record<string, string>) => b.post(`${env.base}/6/region/grid_karyawan/report`, { __csrf: field(p.body, '__csrf')!, ...form });
      let r = await post({ action: 'save', name: 'Gaji tinggi', kind: 'private' });
      assert.equal(r.statusCode, 303);
      assert.match(String(r.headers.location), /\/6#grid_karyawan$/);
      let { g } = await grid(b);
      assert.match(g, /r-chip--report">[\s\S]*?Laporan: Gaji tinggi/);
      assert.match(g, /class="r-ir-problem">[\s\S]*?disimpan/, 'the report action says what it did, once');
      assert.doesNotMatch(gridHtml((await b.open(url())).body, 'grid_karyawan'), /disimpan/);
      // the report forms reload the page after asking about unsaved changes
      p = await b.open(url());
      assert.match(p.body, /<form id="ir-grid_karyawan-r" method="get"[^>]*data-grid-form/);
      ({ g } = await grid(b, '?grid_karyawan__rpt='));
      assert.deepEqual(names(g), ALL, 'the primary report');
      const id = (await env.pool.query(`select id from rpx.saved_reports where name = 'Gaji tinggi' and region_sid = 'grid_karyawan'`)).rows[0].id;
      ({ g } = await grid(b, `?grid_karyawan__rpt=${id}`));
      assert.deepEqual(names(g), ['Bambang Sutrisno', 'Sri Wahyuni', 'Yusuf Hidayat']);
      assert.match(g, /<span class="r-agg__fn">Jumlah<\/span> 38\.000\.000</);
      // staf (SDM, not SDM_ADMIN) may save private reports, not public ones
      const staf = await user('staf');
      p = await staf.open(url());
      r = await staf.post(`${env.base}/6/region/grid_karyawan/report`, { __csrf: field(p.body, '__csrf')!, action: 'save', name: 'Publik', kind: 'public' });
      assert.equal(r.statusCode, 303);
      assert.equal((await env.pool.query(`select count(*)::int as n from rpx.saved_reports where name = 'Publik'`)).rows[0].n, 0);
      assert.doesNotMatch(gridHtml((await staf.open(url())).body, 'grid_karyawan'), /Laporan: Gaji tinggi/, 'private to iwan');
   });
});
