import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSpec, SpecError } from '../src/spec/import.ts';
import { exportSpec } from '../src/spec/export.ts';
import { Browser, field, setup, type Env } from './helpers.ts';

// A2 sesi 4: the rest of the interactive grid.
// - Row processes (padanan a process whose Editable Region is the grid): plpgsql processes naming a grid run once per
//   new, changed or deleted row when the grid is saved, with the row's columns as binds and :APEX$ROW_STATUS = C/U/D.
//   ig_dml is the grid's own row saving: without code the built-in insert/update/delete (also when the spec lists
//   none, then first), with code the code saves the row instead. An error stops the save and is shown on its row.
// - Link columns (padanan Link column): a column with link opens another page for its row and is not edited.
// emp page 6 writes every saved row to riwayat_karyawan and links No. to the form (page 2, a dialog).

const problems = (text: string) => {
   try { parseSpec(text); } catch (e) { if (e instanceof SpecError) return e.problems.join('\n'); throw e; }
   return '';
};
const GRID = `      - static_id: g
        type: interactive_grid
        source: { table: karyawan }
        columns:
          - { name: EMPNO, is_pk: true }
          - { name: NAMA, required: true }
          - { name: GAJI, edit: number }`;
const spec = (regions: string, processes = '') => `
app: emp
name: Uji proses grid
parsing_schema: demo_app
pages:
  - page: 1
    name: Satu
    regions:
${regions}
${processes ? `    processes:\n${processes}` : ''}
  - page: 2
    name: Dua
    mode: modal
    regions:
      - { static_id: s, type: static, source: { html: "<p>Dua</p>" } }
  - page: 3
    name: Tiga
    authorization: admin
    regions:
      - { static_id: s, type: static, source: { html: "<p>Tiga</p>" } }
  - page: 4
    name: Empat
    regions:
      - { static_id: s, type: static, source: { html: "<p>Empat</p>" } }
authorization:
  - { name: admin, type: group_member, source: SDM_ADMIN }
`;

describe('grid row processes and link columns: spec checks', () => {
   test('valid: plpgsql row processes, an ig_dml with and without code, a link column', () => {
      assert.equal(problems(spec(`${GRID}\n          - { name: JABATAN, link: { page: 2 } }`, `      - { name: a, type: plpgsql, region: g, code: "null;" }
      - { name: b, type: ig_dml, region: g }
      - { name: c, type: plpgsql, region: g, code: "null;", condition: { sql_expression: ":APEX$ROW_STATUS = 'D'" }, success_msg: ok, error_msg: gagal }`)), '');
      assert.equal(problems(spec(GRID, `      - { name: b, type: ig_dml, region: g, code: "insert into karyawan (nama, gaji) values (:NAMA, 1);" }`)), '');
   });
   const cases: [string, string, string, RegExp][] = [
      ['ig_dml without region', GRID, `      - { name: a, type: ig_dml }`, /ig_dml needs region, an interactive_grid on this page/],
      ['ig_dml on a report', `${GRID}\n      - { static_id: r, type: classic_report, source: { sql: "select 1 as a" } }`, `      - { name: a, type: ig_dml, region: r }`, /ig_dml needs region/],
      ['two ig_dml for one grid', GRID, `      - { name: a, type: ig_dml, region: g }\n      - { name: b, type: ig_dml, region: g }`, /grid g already has an ig_dml process/],
      ['when_button on a row process', GRID, `      - { name: a, type: plpgsql, region: g, code: "null;", when_button: SIMPAN }`, /when_button does not apply to a grid row process/],
      ['a row process before header', GRID, `      - { name: a, type: plpgsql, region: g, code: "null;", point: before_header }`, /runs when the grid is saved \(point after_submit\)/],
      ['another process type on a grid', GRID, `      - { name: a, type: clear_cache, region: g }`, /a process on a grid is plpgsql \(per row\) or ig_dml/],
      ['an edited link column', `${GRID}\n          - { name: JABATAN, edit: text, link: { page: 2 } }`, '', /a link column is not edited/],
      ['a required link column', `${GRID}\n          - { name: JABATAN, required: true, link: { page: 2 } }`, '', /a link column is not edited, so required/],
   ];
   for (const [name, regions, procs, re] of cases) test(`rejected: ${name}`, () => assert.match(problems(spec(regions, procs)), re));
});

type Row = { pk: string; rv: string; html: string };
const rowsOf = (body: string): Row[] => [...body.matchAll(/<tr data-row data-pk="([^"]+)" data-rv="([^"]+)">([\s\S]*?)<\/tr>/g)]
   .map(m => ({ pk: m[1].replace(/&quot;/g, '"'), rv: m[2], html: m[3] }));
const cell = (row: Row, col: string) => new RegExp(`<td data-col="${col}" data-value="([^"]*)"`).exec(row.html)?.[1];
const metaOf = (body: string) => JSON.parse(/<script type="application\/json" data-grid-meta>([^<]*)<\/script>/.exec(body)![1]);
type Problem = { row: string; col: string | null; message: string };
const listed = (body: string) => (JSON.parse(body).problems as Problem[]).map(x => `${x.row} ${x.col}: ${x.message}`);

function helpers(get: () => Env, pageNo: number, sid: string) {
   const open = async (b: Browser) => {
      const p = await b.open(`${get().base}/${pageNo}`);
      assert.equal(p.statusCode, 200);
      return { body: p.body, csrf: field(p.body, '__csrf')!, rows: rowsOf(p.body) };
   };
   const save = (b: Browser, csrf: string, changes: unknown[]) => get().app.inject({
      method: 'POST', url: `${get().base}/${pageNo}/region/${sid}/grid`, payload: { __csrf: csrf, changes },
      headers: { cookie: [...b.cookies].map(([k, v]) => `${k}=${v}`).join('; '), 'content-type': 'application/json' },
   });
   const db = async (sql: string, params: unknown[] = []) => (await get().pool.query(sql.replaceAll('demo_app', get().schema), params)).rows;
   return { open, save, db };
}

describe('row processes: emp page 6 writes the history of every saved row', () => {
   let env: Env;
   before(async () => { env = await setup(); });
   after(async () => { await env?.close(); });
   const { open, save, db } = helpers(() => env, 6, 'grid_karyawan');

   test('insert, update and delete: one history row each, after the row is saved (the new key is bound)', async () => {
      await db(`insert into demo_app.karyawan (nama, gaji) values ('Akan Dihapus', 1000)`);
      const b = new Browser(env);
      await b.login();
      const { csrf, rows } = await open(b);
      const victim = rows.find(r => cell(r, 'NAMA') === 'Akan Dihapus')!;
      const first = rows.find(r => cell(r, 'NAMA') === 'Sri Wahyuni')!;
      const r = await save(b, csrf, [
         { id: 'n1', op: 'insert', values: { NAMA: 'Baru Lewat Grid', GAJI: '4.500.000', TGL_MASUK: '2026-01-05' } },
         { id: first.pk, op: 'update', pk: first.pk, rv: first.rv, values: { GAJI: '9000000' } },
         { id: victim.pk, op: 'delete', pk: victim.pk, rv: victim.rv },
      ]);
      assert.equal(r.statusCode, 200, r.body);
      assert.deepEqual(JSON.parse(r.body), { inserted: 1, updated: 1, deleted: 1 });
      const newNo = (await db(`select empno from demo_app.karyawan where nama = 'Baru Lewat Grid'`))[0].empno;
      const hist = await db('select empno, aksi, nama, gaji::text as gaji, oleh from demo_app.riwayat_karyawan order by id');
      assert.deepEqual(hist, [
         { empno: newNo, aksi: 'C', nama: 'Baru Lewat Grid', gaji: '4500000.00', oleh: 'iwan' },
         { empno: Number(JSON.parse(first.pk)[0]), aksi: 'U', nama: 'Sri Wahyuni', gaji: '9000000.00', oleh: 'iwan' },
         { empno: Number(JSON.parse(victim.pk)[0]), aksi: 'D', nama: 'Akan Dihapus', gaji: '1000.00', oleh: 'iwan' },
      ]);
      // the history region shows it after a reload
      const again = await open(b);
      assert.match(again.body, /Riwayat perubahan/);
      assert.match(again.body, /Baru Lewat Grid/);
   });

   test('a refused save runs no row process', async () => {
      const b = new Browser(env);
      await b.login();
      const { csrf } = await open(b);
      const before_ = await db('select count(*)::int as n from demo_app.riwayat_karyawan');
      const r = await save(b, csrf, [{ id: 'n1', op: 'insert', values: { NAMA: 'Sri Wahyuni', GAJI: '100', TGL_MASUK: '2026-01-05' } }]);
      assert.equal(r.statusCode, 422);
      assert.deepEqual(await db('select count(*)::int as n from demo_app.riwayat_karyawan'), before_);
   });

   test('link column: No. opens the form for its row in a dialog and is not edited', async () => {
      const b = new Browser(env);
      await b.login();
      const { body, rows } = await open(b);
      const sri = rows.find(r => cell(r, 'NAMA') === 'Sri Wahyuni')!;
      const no = JSON.parse(sri.pk)[0];
      assert.match(sri.html, new RegExp(`<td data-col="EMPNO" data-value="${no}" class="r-num"><a class="r-cell-link" href="[^"]*/2\\?[^"]*P2_EMPNO=${no}[^"]*" data-dialog="md"[^>]* data-grid-dialog>${no}</a></td>`));
      const empno = metaOf(body).columns.find((c: { name: string }) => c.name === 'EMPNO');
      assert.equal(empno.edit, undefined);
      // the form it opens is the row's
      const href = /<a class="r-cell-link" href="([^"]+)"/.exec(sri.html)![1].replace(/&amp;/g, '&');
      const form = await b.open(href);
      assert.equal(form.statusCode, 200);
      assert.equal(field(form.body, 'P2_NAMA'), 'Sri Wahyuni');
   });

   test('export keeps the row process and the link column', async () => {
      const s = await exportSpec(env.pool, env.ws, 'emp');
      const p6 = s.pages.find(p => p.page === 6)!;
      assert.deepEqual(p6.processes!.map(p => [p.name, p.type, p.region]), [['catat_riwayat', 'plpgsql', 'grid_karyawan']]);
      assert.deepEqual(p6.regions![0].columns![0].link, { page: 2, items: { P2_EMPNO: '#EMPNO#' }, clear_cache: '2' });
   });
});

describe('row processes: order, conditions, errors and ig_dml with code', () => {
   let env: Env;
   const procs = `      - name: tolak_gaji_kecil
        type: plpgsql
        region: g
        error_msg: Gaji ditolak.
        condition: { sql_expression: ":APEX$ROW_STATUS = 'U'" }
        code: |
          if :GAJI::numeric < 1000 then
             raise exception 'gaji % terlalu kecil untuk %', :GAJI, :NAMA;
          end if;
      - name: simpan
        type: ig_dml
        region: g
        code: |
          if :APEX$ROW_STATUS = 'C' then
             insert into karyawan (nama, gaji) values (upper(:NAMA), :GAJI::numeric);
          elsif :APEX$ROW_STATUS = 'U' then
             update karyawan set nama = upper(:NAMA), gaji = :GAJI::numeric where empno = :EMPNO::int;
          else
             update karyawan set aktif = false where empno = :EMPNO::int;
          end if;
      - name: catat
        type: plpgsql
        region: g
        success_msg: Riwayat dicatat.
        code: |
          insert into riwayat_karyawan (empno, aksi, nama, gaji, oleh)
          values (coalesce(:EMPNO::int, 0), :APEX$ROW_STATUS, :NAMA, :GAJI::numeric, :APP_USER);`;
   before(async () => { env = await setup(spec(`${GRID}\n          - { name: JABATAN, link: { page: 4 } }\n          - { name: TGL_MASUK, link: { page: 3 } }`, procs)); });
   after(async () => { await env?.close(); });
   const { open, save, db } = helpers(() => env, 1, 'g');

   test('ig_dml with code saves the rows instead of the built-in DML; processes run in order with the success message', async () => {
      await db(`insert into demo_app.karyawan (nama, gaji) values ('kecil satu', 5000), ('dinonaktifkan', 5000)`);
      const b = new Browser(env);
      await b.login();
      const { csrf, rows } = await open(b);
      const one = rows.find(r => cell(r, 'NAMA') === 'kecil satu')!;
      const off = rows.find(r => cell(r, 'NAMA') === 'dinonaktifkan')!;
      const r = await save(b, csrf, [
         { id: 'n1', op: 'insert', values: { NAMA: 'lewat kode', GAJI: '2000' } },
         { id: one.pk, op: 'update', pk: one.pk, rv: one.rv, values: { GAJI: '6000' } },
         { id: off.pk, op: 'delete', pk: off.pk, rv: off.rv },
      ]);
      assert.equal(r.statusCode, 200, r.body);
      assert.deepEqual(JSON.parse(r.body), { inserted: 1, updated: 1, deleted: 1, message: 'Riwayat dicatat.' });
      assert.equal((await db(`select count(*)::int as n from demo_app.karyawan where nama = 'LEWAT KODE'`))[0].n, 1);
      assert.equal((await db(`select nama, gaji::int as gaji from demo_app.karyawan where empno = $1`, [Number(JSON.parse(one.pk)[0])]))[0].nama, 'KECIL SATU');
      // the delete was a deactivation, done by the code: the row is still there
      assert.deepEqual(await db(`select aktif from demo_app.karyawan where nama = 'dinonaktifkan'`), [{ aktif: false }]);
      // without the built-in DML no new key comes back: the history sees what the code had (0 for the new row)
      assert.deepEqual((await db('select empno, aksi from demo_app.riwayat_karyawan order by id')).map(x => `${x.empno === 0 ? 0 : 'n'} ${x.aksi}`), ['0 C', 'n U', 'n D']);
   });

   test('an error in a row process stops the save: nothing is kept, the message is on the row', async () => {
      await db(`insert into demo_app.karyawan (nama, gaji) values ('kecil dua', 5000)`);
      const b = new Browser(env);
      await b.login();
      const { csrf, rows } = await open(b);
      const two = rows.find(r => cell(r, 'NAMA') === 'kecil dua')!;
      const hist = await db('select count(*)::int as n from demo_app.riwayat_karyawan');
      const r = await save(b, csrf, [
         { id: 'n1', op: 'insert', values: { NAMA: 'tidak jadi', GAJI: '10' } },   // a new row: the condition (U only) skips the check
         { id: two.pk, op: 'update', pk: two.pk, rv: two.rv, values: { GAJI: '10' } },
      ]);
      assert.equal(r.statusCode, 422, r.body);
      assert.deepEqual(listed(r.body), [`${two.pk} null: Gaji ditolak. (gaji 10 terlalu kecil untuk kecil dua)`]);
      assert.equal((await db(`select count(*)::int as n from demo_app.karyawan where nama ilike 'tidak jadi'`))[0].n, 0);
      assert.deepEqual(await db('select count(*)::int as n from demo_app.riwayat_karyawan'), hist);
      assert.equal((await db(`select gaji::int as g from demo_app.karyawan where nama = 'kecil dua'`))[0].g, 5000);
   });

   test('link columns: plain text to a page the user may not open; a normal page reloads (confirm on unsaved changes)', async () => {
      await db(`update demo_app.karyawan set jabatan = 'Analis' where jabatan is null`);
      const b = new Browser(env);
      await b.login('staf');                      // not SDM_ADMIN: page 3 is closed to staf
      const { body, rows } = await open(b);
      const row = rows[0];
      assert.match(row.html, /<td data-col="JABATAN" data-value="[^"]+"><a class="r-cell-link" href="[^"]*\/4" data-grid-nav>/);
      assert.match(row.html, /<td data-col="TGL_MASUK" data-value="[^"]+">\d{2}-\d{2}-\d{4}<\/td>/);
      const cols = metaOf(body).columns as { name: string; edit?: string }[];
      assert.deepEqual(cols.filter(c => c.edit).map(c => c.name), ['NAMA', 'GAJI']);
      // a link column is never saved from the grid
      const r = await save(b, field(body, '__csrf')!, [{ id: row.pk, op: 'update', pk: row.pk, rv: row.rv, values: { JABATAN: 'x' } }]);
      assert.equal(r.statusCode, 400);
      assert.match(JSON.parse(r.body).error, /Kolom JABATAN tidak bisa diubah/);
      const admin = new Browser(env);
      await admin.login();
      const a = await open(admin);
      assert.match(a.rows[0].html, /<td data-col="TGL_MASUK" data-value="[^"]+"><a class="r-cell-link" href="[^"]*\/3"/);
   });
});
