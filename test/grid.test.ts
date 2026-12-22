import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSpec, SpecError } from '../src/spec/import.ts';
import { Browser, field, setup, type Env } from './helpers.ts';

// A2 sesi 1: interactive grid. Spec checks, the rendered table, and saving: values checked like page items,
// one transaction, signed row versions (only rows this session was shown can be changed; a row changed by someone
// else is refused, not overwritten), the workspace role. The browser side is in e2e/grid.spec.ts.

const problems = (text: string) => {
   try { parseSpec(text); } catch (e) { if (e instanceof SpecError) return e.problems.join('\n'); throw e; }
   return '';
};
const page = (region: string) => `
app: emp
name: Uji grid
parsing_schema: demo_app
lovs:
  DEPT: { sql: "select nama, deptno from departemen" }
pages:
  - page: 1
    name: Satu
    regions:
${region}
`;

describe('interactive grid: spec checks', () => {
   test('valid: table, primary key, edited columns', () => {
      assert.equal(problems(page(`      - static_id: g
        type: interactive_grid
        source: { table: karyawan }
        sort: { column: NAMA, dir: asc }
        columns:
          - { name: EMPNO, is_pk: true }
          - { name: NAMA, required: true, max_length: 50 }
          - { name: DEPTNO, edit: select, lov: DEPT }
          - { name: STATUS_KERJA, edit: select, lov: { static: [{ display: Tetap, return: TETAP }] } }
          - { name: AKTIF, edit: switch }
          - { name: TGL_MASUK, edit: display_only }`)), '');
   });
   const cases: [string, string, RegExp][] = [
      ['no table', `      - { static_id: g, type: interactive_grid, source: { sql: "select 1" }, columns: [{ name: A, is_pk: true }] }`, /interactive_grid needs source.table/],
      ['no columns', `      - { static_id: g, type: interactive_grid, source: { table: karyawan } }`, /interactive_grid needs columns/],
      ['no primary key', `      - { static_id: g, type: interactive_grid, source: { table: karyawan }, columns: [{ name: NAMA }] }`, /needs a column with is_pk: true/],
      ['edited primary key', `      - { static_id: g, type: interactive_grid, source: { table: karyawan }, columns: [{ name: EMPNO, is_pk: true, edit: number }] }`, /a primary key column is not edited/],
      ['select without lov', `      - { static_id: g, type: interactive_grid, source: { table: karyawan }, columns: [{ name: EMPNO, is_pk: true }, { name: DEPTNO, edit: select }] }`, /edit select needs lov/],
      ['lov without select', `      - { static_id: g, type: interactive_grid, source: { table: karyawan }, columns: [{ name: EMPNO, is_pk: true }, { name: DEPTNO, lov: DEPT }] }`, /lov only applies to edit select/],
      ['unknown shared lov', `      - { static_id: g, type: interactive_grid, source: { table: karyawan }, columns: [{ name: EMPNO, is_pk: true }, { name: DEPTNO, edit: select, lov: NOPE }] }`, /shared lov "NOPE" is not defined/],
      ['max_length on a number', `      - { static_id: g, type: interactive_grid, source: { table: karyawan }, columns: [{ name: EMPNO, is_pk: true }, { name: GAJI, edit: number, max_length: 5 }] }`, /max_length only applies to text cells/],
      ['column name that is not an identifier', `      - { static_id: g, type: interactive_grid, source: { table: karyawan }, columns: [{ name: EMPNO, is_pk: true }, { name: "nama; drop" }] }`, /a grid column is a table column name/],
      ['duplicate column', `      - { static_id: g, type: interactive_grid, source: { table: karyawan }, columns: [{ name: EMPNO, is_pk: true }, { name: NAMA }, { name: nama }] }`, /duplicate column/],
      ['items in a grid', `      - { static_id: g, type: interactive_grid, source: { table: karyawan }, columns: [{ name: EMPNO, is_pk: true }], items: [{ name: P1_X, type: text }] }`, /has columns, not items/],
      ['edit on a report column', `      - { static_id: r, type: classic_report, source: { sql: "select 1 as a" }, columns: [{ name: A, edit: text }] }`, /only apply to interactive_grid columns/],
      ['an edited link column', `      - { static_id: g, type: interactive_grid, source: { table: karyawan }, columns: [{ name: EMPNO, is_pk: true }, { name: NAMA, edit: text, link: { page: 1 } }] }`, /a link column is not edited/],
   ];
   for (const [name, region, re] of cases) test(`rejected: ${name}`, () => assert.match(problems(page(region)), re));
});

describe('interactive grid: render and save (emp page 6)', () => {
   let env: Env;
   before(async () => { env = await setup(); });
   after(async () => { await env?.close(); });

   const rowsOf = (body: string) => [...body.matchAll(/<tr data-row data-pk="([^"]+)" data-rv="([^"]+)">([\s\S]*?)<\/tr>/g)]
      .map(m => ({ pk: m[1].replace(/&quot;/g, '"'), rv: m[2], html: m[3] }));
   const cell = (row: { html: string }, col: string) => new RegExp(`<td data-col="${col}" data-value="([^"]*)"[^>]*>([^<]*)<`).exec(row.html);
   async function open(b: Browser) {
      const p = await b.open(`${env.base}/6`);
      assert.equal(p.statusCode, 200);
      return { body: p.body, csrf: field(p.body, '__csrf')!, rows: rowsOf(p.body) };
   }
   const save = (b: Browser, csrf: string, changes: unknown[]) => env.app.inject({
      method: 'POST', url: `${env.base}/6/region/grid_karyawan/grid`, payload: { __csrf: csrf, changes },
      headers: { cookie: [...b.cookies].map(([k, v]) => `${k}=${v}`).join('; '), 'content-type': 'application/json' },
   });
   const db = async (sql: string, params: unknown[] = []) => (await env.pool.query(sql.replaceAll('demo_app', env.schema), params)).rows;

   test('the table: one row per karyawan, values as edited and as shown, signed versions, column metadata', async () => {
      const b = new Browser(env);
      await b.login();
      const { body, rows } = await open(b);
      const count = (await db('select count(*)::int as n from demo_app.karyawan'))[0].n;
      assert.equal(rows.length, Math.min(10, count));
      assert.match(body, /<div class="r-grid" data-grid="grid_karyawan" data-grid-url="\/r\/\w+\/emp\/6\/region\/grid_karyawan\/grid">/);
      const meta = JSON.parse(/<script type="application\/json" data-grid-meta>([^<]*)<\/script>/.exec(body)![1]);
      assert.deepEqual(meta.columns.map((c: { name: string; edit?: string }) => [c.name, c.edit ?? null]),
         [['EMPNO', null], ['NAMA', 'text'], ['JABATAN', 'text'], ['DEPTNO', 'select'], ['TGL_MASUK', 'date'], ['GAJI', 'number'], ['AKTIF', 'switch']]);
      assert.ok(meta.columns[3].options.some((o: string[]) => o[1] === 'Produksi'));
      const first = rows[0];
      assert.match(first.pk, /^\["\d+"\]$/);
      assert.match(first.rv, /^[\w-]{32}\.[\w-]+$/);
      const dept = cell(first, 'DEPTNO')!;
      assert.match(dept[1], /^\d+$/);
      assert.ok(meta.columns[3].options.some((o: string[]) => o[0] === dept[1] && o[1] === dept[2]), 'select shows the list text');
      assert.match(cell(first, 'TGL_MASUK')![1], /^\d{4}-\d{2}-\d{2}$/);
      assert.match(cell(first, 'TGL_MASUK')![2], /^\d{2}-\d{2}-\d{4}$/);
      assert.deepEqual([cell(first, 'AKTIF')![1], cell(first, 'AKTIF')![2]], ['Y', 'Ya']);
      assert.match(cell(first, 'GAJI')![2], /^\d{1,3}(\.\d{3})+$/, 'id-ID grouping');
      // sorted by name; the editing tools wait for JavaScript
      const names = rows.map(r => cell(r, 'NAMA')![1]);
      assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b, 'en')));
      assert.match(body, /<div class="r-ir-toolbar__end" data-grid-edit-tools hidden>/);
   });

   test('save: insert, update and delete in one request; empty cells of a new row take the column default', async () => {
      const b = new Browser(env);
      await b.login();
      const { csrf, rows } = await open(b);
      const victim = (await db(`insert into demo_app.karyawan (nama, gaji) values ('Hapus Saya', 1000) returning empno`))[0].empno;
      const again = await open(b);
      const del = again.rows.find(r => cell(r, 'NAMA')![1] === 'Hapus Saya')!;
      const upd = rows[0];
      const r = await save(b, again.csrf, [
         { id: 'n1', op: 'insert', values: { NAMA: 'Baru Grid', JABATAN: '', DEPTNO: '2', TGL_MASUK: '2026-12-01', GAJI: '7500000,5', AKTIF: 'N' } },
         { id: upd.pk, op: 'update', pk: upd.pk, rv: again.rows[0].rv, values: { JABATAN: 'Diubah dari grid' } },
         { id: del.pk, op: 'delete', pk: del.pk, rv: del.rv },
      ]);
      assert.equal(r.statusCode, 200, r.body);
      assert.deepEqual(JSON.parse(r.body), { inserted: 1, updated: 1, deleted: 1 });
      const added = (await db(`select jabatan, deptno, tgl_masuk::text, gaji::text, aktif, status_kerja from demo_app.karyawan where nama = 'Baru Grid'`))[0];
      assert.deepEqual(added, { jabatan: null, deptno: 2, tgl_masuk: '2026-12-01', gaji: '7500000.50', aktif: false, status_kerja: 'TETAP' });
      assert.equal((await db('select jabatan from demo_app.karyawan where empno = $1', [Number(JSON.parse(upd.pk)[0])]))[0].jabatan, 'Diubah dari grid');
      assert.equal((await db('select count(*)::int as n from demo_app.karyawan where empno = $1', [victim]))[0].n, 0);
      void csrf;
   });

   test('checked like page items: per cell problems, and nothing is saved when one cell is wrong', async () => {
      const b = new Browser(env);
      await b.login();
      const { csrf, rows } = await open(b);
      const before_ = await db('select count(*)::int as n from demo_app.karyawan');
      const r = await save(b, csrf, [
         { id: 'n1', op: 'insert', values: { NAMA: 'Sah', GAJI: '100', TGL_MASUK: '2026-01-02' } },
         { id: 'n2', op: 'insert', values: { NAMA: '', GAJI: 'seratus', DEPTNO: '999', TGL_MASUK: '2026-02-30', AKTIF: 'mungkin' } },
         { id: 'n3', op: 'insert', values: { NAMA: 'x'.repeat(121) } },
         { id: rows[0].pk, op: 'update', pk: rows[0].pk, rv: rows[0].rv, values: { GAJI: '' } },
      ]);
      assert.equal(r.statusCode, 422);
      const out = JSON.parse(r.body);
      assert.match(out.error, /belum disimpan/);
      const got = out.problems.map((x: { row: string; col: string; message: string }) => `${x.row} ${x.col}: ${x.message}`);
      for (const want of [
         /^n2 NAMA: Nama wajib diisi\.$/, /^n2 GAJI: Gaji pokok \(Rp\) harus berupa angka/, /^n2 DEPTNO: Departemen: pilihan "999" tidak ada di daftar\.$/,
         /^n2 TGL_MASUK: Tanggal masuk harus berupa tanggal yang valid/, /^n2 AKTIF: Aktif: nilai tidak valid\.$/,
         /^n3 NAMA: Nama maksimal 120 karakter\.$/, /^n3 TGL_MASUK: Tanggal masuk wajib diisi\.$/, /^n3 GAJI: Gaji pokok \(Rp\) wajib diisi\.$/,
         /^\["\d+"\] GAJI: Gaji pokok \(Rp\) wajib diisi\.$/,
      ]) assert.ok(got.some((g: string) => want.test(g)), `${want} in\n${got.join('\n')}`);
      assert.ok(!got.some((g: string) => g.startsWith('n1 ')), 'the valid row has no problem');
      assert.deepEqual(await db('select count(*)::int as n from demo_app.karyawan'), before_, 'not even the valid row was saved');
   });

   test('a database error is reported on its row and rolls everything back', async () => {
      const b = new Browser(env);
      await b.login();
      const { csrf, rows } = await open(b);
      const name0 = cell(rows[0], 'NAMA')![1];
      const r = await save(b, csrf, [
         { id: rows[0].pk, op: 'update', pk: rows[0].pk, rv: rows[0].rv, values: { NAMA: 'Tidak jadi' } },
         { id: 'n1', op: 'insert', values: { NAMA: 'Gaji nol', GAJI: '0', TGL_MASUK: '2026-01-01' } },
      ]);
      assert.equal(r.statusCode, 422);
      const out = JSON.parse(r.body);
      assert.deepEqual(out.problems.map((x: { row: string; col: string | null }) => [x.row, x.col]), [['n1', null]]);
      assert.equal(out.problems[0].message, 'Gaji harus lebih dari 0.', 'the emp error handling names the constraint in words');
      assert.equal((await db('select nama from demo_app.karyawan where empno = $1', [Number(JSON.parse(rows[0].pk)[0])]))[0].nama, name0);
   });

   test('lost update: a row changed by someone else since it was shown is refused (409), the other change kept', async () => {
      const b = new Browser(env);
      await b.login();
      const { csrf, rows } = await open(b);
      const empno = Number(JSON.parse(rows[1].pk)[0]);
      await db(`update demo_app.karyawan set jabatan = 'Orang lain' where empno = $1`, [empno]);
      const r = await save(b, csrf, [{ id: rows[1].pk, op: 'update', pk: rows[1].pk, rv: rows[1].rv, values: { JABATAN: 'Saya' } }]);
      assert.equal(r.statusCode, 409);
      assert.match(JSON.parse(r.body).problems[0].message, /diubah pengguna lain/);
      assert.equal((await db('select jabatan from demo_app.karyawan where empno = $1', [empno]))[0].jabatan, 'Orang lain');
      // deleted meanwhile
      const fresh = await open(b);
      const gone = fresh.rows[2];
      await db('delete from demo_app.karyawan where empno = $1', [Number(JSON.parse(gone.pk)[0])]);
      const r2 = await save(b, fresh.csrf, [{ id: gone.pk, op: 'update', pk: gone.pk, rv: gone.rv, values: { JABATAN: 'x' } }]);
      assert.equal(r2.statusCode, 409);
      assert.match(JSON.parse(r2.body).problems[0].message, /sudah dihapus pengguna lain/);
   });

   test('security: forged keys and versions, unknown columns, no CSRF, no session, no right to the page', async () => {
      const b = new Browser(env);
      await b.login();
      const { csrf, rows } = await open(b);
      const other = (await db(`insert into demo_app.karyawan (nama, gaji) values ('Tak terlihat', 5) returning empno`))[0].empno;
      // a version token of another row does not open this one
      const forged = await save(b, csrf, [{ id: 'x', op: 'delete', pk: JSON.stringify([String(other)]), rv: rows[0].rv }]);
      assert.equal(forged.statusCode, 400);
      assert.equal((await db('select count(*)::int as n from demo_app.karyawan where empno = $1', [other]))[0].n, 1);
      const noRv = await save(b, csrf, [{ id: 'x', op: 'update', pk: rows[0].pk, values: { NAMA: 'x' } }]);
      assert.equal(noRv.statusCode, 400);
      // the primary key and columns that are not edited cannot be written
      for (const values of [{ EMPNO: '999' }, { STATUS_KERJA: 'MAGANG' }, { 'nama = null --': 'x' }]) {
         const res = await save(b, csrf, [{ id: rows[0].pk, op: 'update', pk: rows[0].pk, rv: rows[0].rv, values }]);
         assert.equal(res.statusCode, 400, JSON.stringify(values));
      }
      assert.equal((await save(b, csrf, [])).statusCode, 400);
      assert.equal((await save(b, csrf, Array.from({ length: 501 }, (_, i) => ({ id: `n${i}`, op: 'insert', values: { NAMA: 'x' } })))).statusCode, 400);
      assert.equal((await save(b, csrf, [{ id: 'n', op: 'drop', values: {} }])).statusCode, 400);
      assert.equal((await save(b, 'salah', [{ id: 'n1', op: 'insert', values: { NAMA: 'x', GAJI: '1', TGL_MASUK: '2026-01-01' } }])).statusCode, 403);
      const anon = new Browser(env);
      assert.equal((await save(anon, csrf, [{ id: 'n1', op: 'insert', values: { NAMA: 'x' } }])).statusCode, 401);
      // page 6 is for the SDM group only
      const tamu = new Browser(env);
      await tamu.login('tamu');
      const tp = await tamu.open(`${env.base}/1`);
      const res = await save(tamu, field(tp.body, '__csrf')!, [{ id: 'n1', op: 'insert', values: { NAMA: 'Tamu', GAJI: '1', TGL_MASUK: '2026-01-01' } }]);
      assert.equal(res.statusCode, 403);
      assert.equal((await db(`select count(*)::int as n from demo_app.karyawan where nama = 'Tamu'`))[0].n, 0);
      assert.equal((await env.app.inject({ method: 'POST', url: `${env.base}/6/region/tidak_ada/grid`, payload: {} })).statusCode, 404);
   });

   test('search, sort and paging use the report commands; a table the workspace role cannot read shows a message', async () => {
      const b = new Browser(env);
      await b.login();
      const s = await b.get(`${env.base}/6?grid_karyawan__q=sri`);
      assert.equal(s.statusCode, 303, 'commands are applied, then the address is cleaned');
      const p = await b.open(`${env.base}/6`);
      const names = rowsOf(p.body).map(r => cell(r, 'NAMA')![1]);
      assert.ok(names.length >= 1 && names.every(n => /sri/i.test(n)), names.join());
      const other = await setup(page(`      - static_id: g
        title: Rahasia
        type: interactive_grid
        source: { table: rpx.sessions }
        columns: [{ name: ID, is_pk: true }]`).replace('lovs:\n  DEPT: { sql: "select nama, deptno from departemen" }\n', ''));
      try {
         const b2 = new Browser(other);
         await b2.login();
         const q = await b2.open(`${other.base}/1`);
         assert.match(q.body, /Grid gagal dimuat.[\s\S]*permission denied/);
      } finally {
         await other.close();
      }
   });
});
