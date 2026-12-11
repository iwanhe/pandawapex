import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSpec, SpecError } from '../src/spec/import.ts';
import { exportSpec } from '../src/spec/export.ts';
import { translateBinds } from '../src/engine/bind.ts';
import { Browser, field, setup, type Env } from './helpers.ts';

// A2 sesi 2: saving a grid safely. Row operations (insert / update / delete) each switched off or behind an
// authorization scheme, enforced on the server and reflected in what the browser is offered; the page's validations
// for a grid run once per new or changed row with the row's columns as binds, errors on the cell, nothing saved.
// emp page 6: iwan (SDM, SDM_ADMIN) may do everything, staf (SDM) may add and change but not delete.

const problems = (text: string) => {
   try { parseSpec(text); } catch (e) { if (e instanceof SpecError) return e.problems.join('\n'); throw e; }
   return '';
};
const spec = (region: string, validations = '') => `
app: emp
name: Uji grid
parsing_schema: demo_app
authorization:
  - { name: admin, type: group_member, source: SDM_ADMIN }
pages:
  - page: 1
    name: Satu
    regions:
${region}
${validations ? `    validations:\n${validations}` : ''}
`;
const GRID = `      - static_id: g
        type: interactive_grid
        source: { table: karyawan }
        columns:
          - { name: EMPNO, is_pk: true }
          - { name: NAMA, required: true }
          - { name: JABATAN }
          - { name: GAJI, edit: number }`;

describe('grid operations and row validations: spec checks', () => {
   test('valid: operations with and without a scheme; validations on a grid column or on the whole row', () => {
      assert.equal(problems(spec(`${GRID}
        operations: { insert: false, update: true, delete: { authorization: admin } }`, `      - { name: a, region: g, column: NAMA, type: not_null, error_msg: x }
      - { name: b, region: g, column: GAJI, type: sql_expression, expression: ":GAJI::numeric > 0", error_msg: x }
      - { name: c, region: g, type: fn_returns_error, expression: "return null;" }
      - { name: d, region: g, column: nama, type: regex, expression: "^[A-Z]", error_msg: x }`)), '');
   });
   const cases: [string, string, string, RegExp][] = [
      ['operations on a report', `      - { static_id: r, type: classic_report, source: { sql: "select 1 as a" }, operations: { insert: false } }`, '', /operations only apply to interactive_grid/],
      ['an unknown scheme', `${GRID}\n        operations: { delete: { authorization: nope } }`, '', /operations\.delete: authorization "nope" is not defined/],
      ['an unknown operation', `${GRID}\n        operations: { merge: true }`, '', /must NOT have additional properties/],
      ['region that is not a grid', `${GRID}\n      - { static_id: s, type: static, source: { html: x } }`, `      - { name: a, region: s, type: sql_expression, expression: "true", error_msg: x }`, /region must name an interactive_grid on this page/],
      ['an item on a grid validation', GRID, `      - { name: a, region: g, item: P1_X, type: sql_expression, expression: "true", error_msg: x }`, /names a column, not an item/],
      ['when_button on a grid validation', GRID, `      - { name: a, region: g, when_button: SIMPAN, type: sql_expression, expression: "true", error_msg: x }`, /when_button does not apply to a grid validation/],
      ['not_null without a column', GRID, `      - { name: a, region: g, type: not_null, error_msg: x }`, /not_null needs column/],
      ['regex without a column', GRID, `      - { name: a, region: g, type: regex, expression: x, error_msg: x }`, /regex needs column/],
      ['a column the grid does not have', GRID, `      - { name: a, region: g, column: ALAMAT, type: not_null, error_msg: x }`, /column ALAMAT is not a column of grid g/],
      ['a column without region', GRID, `      - { name: a, column: NAMA, item: P1_X, type: not_null, error_msg: x }`, /column only applies with region/],
   ];
   for (const [name, region, v, re] of cases) test(`rejected: ${name}`, () => assert.match(problems(spec(region, v)), re));

   test(':APEX$ROW_STATUS is one bind name in SQL and in PL/pgSQL', () => {
      assert.deepEqual(translateBinds("select :APEX$ROW_STATUS = 'C' and :GAJI is null", 'sql'), { text: "select $1 = 'C' and $2 is null", names: ['APEX$ROW_STATUS', 'GAJI'] });
      assert.equal(translateBinds("if :apex$row_status = 'U' then", 'plpgsql').text, "if rpx_rt.v('APEX$ROW_STATUS') = 'U' then");
   });
});

type Row = { pk: string; rv: string; html: string };
const rowsOf = (body: string): Row[] => [...body.matchAll(/<tr data-row data-pk="([^"]+)" data-rv="([^"]+)">([\s\S]*?)<\/tr>/g)]
   .map(m => ({ pk: m[1].replace(/&quot;/g, '"'), rv: m[2], html: m[3] }));
const cell = (row: Row, col: string) => new RegExp(`<td data-col="${col}" data-value="([^"]*)"`).exec(row.html)?.[1];
const metaOf = (body: string) => {
   const m = /<script type="application\/json" data-grid-meta>([^<]*)<\/script>/.exec(body);
   return m ? JSON.parse(m[1]) : null;
};
async function open(env: Env, b: Browser, path = '/6') {
   const p = await b.open(`${env.base}${path}`);
   assert.equal(p.statusCode, 200);
   return { body: p.body, csrf: field(p.body, '__csrf')!, rows: rowsOf(p.body) };
}
const saver = (env: Env, pageNo: number, sid: string) => (b: Browser, csrf: string, changes: unknown[]) => env.app.inject({
   method: 'POST', url: `${env.base}/${pageNo}/region/${sid}/grid`, payload: { __csrf: csrf, changes },
   headers: { cookie: [...b.cookies].map(([k, v]) => `${k}=${v}`).join('; '), 'content-type': 'application/json' },
});
type Problem = { row: string; col: string | null; message: string };
const listed = (body: string) => (JSON.parse(body).problems as Problem[]).map(x => `${x.row} ${x.col}: ${x.message}`);

describe('grid operations and row validations: emp page 6', () => {
   let env: Env;
   before(async () => { env = await setup(); });
   after(async () => { await env?.close(); });
   const save = (b: Browser, csrf: string, changes: unknown[]) => saver(env, 6, 'grid_karyawan')(b, csrf, changes);
   const db = async (sql: string, params: unknown[] = []) => (await env.pool.query(sql.replaceAll('demo_app', env.schema), params)).rows;
   const byName = (rows: Row[], nama: string) => rows.find(r => cell(r, 'NAMA') === nama)!;

   test('what each user is offered: iwan every operation, staf no delete', async () => {
      const iwan = new Browser(env);
      await iwan.login();
      const a = await open(env, iwan);
      assert.deepEqual(metaOf(a.body).ops, { insert: true, update: true, delete: true });
      assert.match(a.body, /data-grid-add/);
      const staf = new Browser(env);
      await staf.login('staf');
      const s = await open(env, staf);
      assert.deepEqual(metaOf(s.body).ops, { insert: true, update: true, delete: false });
      assert.match(s.body, /data-grid-add/);
      assert.match(s.body, /data-grid-save/);
   });

   test('staf may add and change rows; a delete is refused whole (403) and nothing is saved', async () => {
      await db(`insert into demo_app.karyawan (nama, gaji) values ('Staf Hapus', 1000)`);
      const staf = new Browser(env);
      await staf.login('staf');
      const { csrf, rows } = await open(env, staf);
      const victim = byName(rows, 'Staf Hapus');
      const first = rows[0];
      const r = await save(staf, csrf, [
         { id: first.pk, op: 'update', pk: first.pk, rv: first.rv, values: { JABATAN: 'Diubah staf' } },
         { id: victim.pk, op: 'delete', pk: victim.pk, rv: victim.rv },
      ]);
      assert.equal(r.statusCode, 403);
      assert.match(JSON.parse(r.body).error, /tidak berhak menghapus/);
      assert.equal((await db(`select count(*)::int as n from demo_app.karyawan where nama = 'Staf Hapus'`))[0].n, 1);
      assert.notEqual((await db('select jabatan from demo_app.karyawan where empno = $1', [Number(JSON.parse(first.pk)[0])]))[0].jabatan, 'Diubah staf');
      const ok = await save(staf, csrf, [
         { id: 'n1', op: 'insert', values: { NAMA: 'Tambahan Staf', GAJI: '5000000', TGL_MASUK: '2026-01-05' } },
         { id: first.pk, op: 'update', pk: first.pk, rv: first.rv, values: { JABATAN: 'Diubah staf' } },
      ]);
      assert.equal(ok.statusCode, 200, ok.body);
      assert.deepEqual(JSON.parse(ok.body), { inserted: 1, updated: 1, deleted: 0 });
      // iwan, admin SDM, may delete
      const iwan = new Browser(env);
      await iwan.login();
      const again = await open(env, iwan);
      const v2 = byName(again.rows, 'Staf Hapus');
      const d = await save(iwan, again.csrf, [{ id: v2.pk, op: 'delete', pk: v2.pk, rv: v2.rv }]);
      assert.equal(d.statusCode, 200, d.body);
      assert.equal((await db(`select count(*)::int as n from demo_app.karyawan where nama = 'Staf Hapus'`))[0].n, 0);
   });

   test('row validations: the error is on the cell; the row is bound whole, also the columns that did not change', async () => {
      const b = new Browser(env);
      await b.login();
      const { csrf, rows } = await open(env, b);
      const sri = byName(rows, 'Sri Wahyuni');
      const agus = byName(rows, 'Agus Prasetyo');
      const before_ = await db('select count(*)::int as n from demo_app.karyawan');
      const r = await save(b, csrf, [
         { id: 'n1', op: 'insert', values: { NAMA: 'sri wahyuni', GAJI: '5000000', TGL_MASUK: '2026-01-05' } },   // same name, other case
         { id: 'n2', op: 'insert', values: { NAMA: 'Manajer Baru', JABATAN: 'Manajer Mutu', GAJI: '9000000', TGL_MASUK: '2026-01-05' } },
         { id: agus.pk, op: 'update', pk: agus.pk, rv: agus.rv, values: { NAMA: 'Sri Wahyuni' } },
         // Sri keeps her own name (:EMPNO comes from the stored row) and her department (:DEPTNO, not sent): valid
         { id: sri.pk, op: 'update', pk: sri.pk, rv: sri.rv, values: { JABATAN: 'Manajer Gudang' } },
      ]);
      assert.equal(r.statusCode, 422, r.body);
      assert.match(JSON.parse(r.body).error, /belum disimpan/);
      assert.deepEqual(listed(r.body).sort(), [
         'n1 NAMA: Nama ini sudah dipakai karyawan lain.',
         'n2 JABATAN: Manajer harus punya departemen.',
         `${agus.pk} NAMA: Nama ini sudah dipakai karyawan lain.`,
      ].sort());
      assert.deepEqual(await db('select count(*)::int as n from demo_app.karyawan'), before_);
      assert.equal((await db('select jabatan from demo_app.karyawan where empno = $1', [Number(JSON.parse(sri.pk)[0])]))[0].jabatan, 'Kepala Gudang');
      // the same changes without the wrong rows are saved
      const ok = await save(b, csrf, [
         { id: 'n2', op: 'insert', values: { NAMA: 'Manajer Baru', JABATAN: 'Manajer Mutu', DEPTNO: '2', GAJI: '9000000', TGL_MASUK: '2026-01-05' } },
         { id: sri.pk, op: 'update', pk: sri.pk, rv: sri.rv, values: { JABATAN: 'Manajer Gudang' } },
      ]);
      assert.equal(ok.statusCode, 200, ok.body);
      // clearing the department of a manager is caught although only DEPTNO was sent (the error is on JABATAN, the value checked)
      const fresh = await open(env, b);
      const sri2 = byName(fresh.rows, 'Sri Wahyuni');
      const clear = await save(b, fresh.csrf, [{ id: sri2.pk, op: 'update', pk: sri2.pk, rv: sri2.rv, values: { DEPTNO: '' } }]);
      assert.equal(clear.statusCode, 422);
      assert.deepEqual(listed(clear.body), [`${sri2.pk} JABATAN: Manajer harus punya departemen.`]);
   });

   test('a row with a wrong cell is not validated further; the other rows are, in the same answer', async () => {
      const b = new Browser(env);
      await b.login();
      const { csrf } = await open(env, b);
      const r = await save(b, csrf, [
         { id: 'n1', op: 'insert', values: { NAMA: 'Sri Wahyuni', GAJI: 'banyak', TGL_MASUK: '2026-01-05' } },
         { id: 'n2', op: 'insert', values: { NAMA: 'Dewi Lestari', GAJI: '100', TGL_MASUK: '2026-01-05' } },
      ]);
      assert.equal(r.statusCode, 422);
      const got = listed(r.body);
      assert.ok(got.some(x => /^n1 GAJI: .*angka/.test(x)), got.join('\n'));
      assert.ok(!got.some(x => x.startsWith('n1 NAMA')), 'n1 has a wrong cell, so its name is not checked yet');
      assert.ok(got.includes('n2 NAMA: Nama ini sudah dipakai karyawan lain.'), got.join('\n'));
   });

   test('export keeps operations and grid validations', async () => {
      const s = await exportSpec(env.pool, env.ws, 'emp');
      const p6 = s.pages.find(p => p.page === 6)!;
      assert.deepEqual(p6.regions![0].operations, { insert: true, update: true, delete: { authorization: 'admin_sdm' } });
      assert.deepEqual(p6.validations!.map(v => [v.name, v.region, v.column, v.item]),
         [['nama_unik', 'grid_karyawan', 'NAMA', undefined], ['manajer_punya_departemen', 'grid_karyawan', 'JABATAN', undefined]]);
   });
});

describe('grid operations and row validations: switched off, row status, conditions, no side effects', () => {
   let env: Env;
   const SPEC = `
app: emp
name: Uji grid 2
parsing_schema: demo_app
authorization:
  - { name: admin, type: group_member, source: SDM_ADMIN }
  - { name: tidak_ada, type: group_member, source: GRUP_KOSONG }
pages:
  - page: 1
    name: Hanya tambah
    regions:
      - static_id: tambah
        type: interactive_grid
        source: { table: karyawan }
        columns: [{ name: EMPNO, is_pk: true }, { name: NAMA, required: true }, { name: JABATAN }, { name: GAJI, edit: number }]
        operations: { update: false, delete: false }
    validations:
      # :APEX$ROW_STATUS: new rows (C) start at 1 million at least; a condition on a row column
      - name: gaji_awal
        region: tambah
        column: GAJI
        type: fn_returns_error
        expression: "if :APEX$ROW_STATUS = 'C' and :GAJI::numeric < 1000000 then return 'Gaji awal ' || :NAMA || ' minimal 1 juta.'; end if; return null;"
      - name: jabatan_huruf_besar
        region: tambah
        column: JABATAN
        type: regex
        expression: "^[A-Z]"
        error_msg: Jabatan diawali huruf besar.
        condition: { item_not_null: JABATAN }
      # a validation that writes, then says no: what it wrote is gone
      - name: tanpa_efek
        region: tambah
        type: fn_boolean
        expression: "insert into departemen (nama, lokasi) values ('Efek ' || :NAMA, 'x'); return :NAMA <> 'Efek';"
        error_msg: Nama Efek tidak boleh.
  - page: 2
    name: Hanya baca
    regions:
      - static_id: baca
        type: interactive_grid
        source: { table: karyawan }
        columns: [{ name: EMPNO, is_pk: true }, { name: NAMA, required: true }]
        operations: { insert: false, update: false, delete: { authorization: tidak_ada } }
`;
   before(async () => { env = await setup(SPEC); });
   after(async () => { await env?.close(); });
   const db = async (sql: string, params: unknown[] = []) => (await env.pool.query(sql.replaceAll('demo_app', env.schema), params)).rows;

   test('only insert: the browser gets no Hapus and no editing of stored rows; the server refuses both', async () => {
      const b = new Browser(env);
      await b.login();
      const { body, csrf, rows } = await open(env, b, '/1');
      assert.deepEqual(metaOf(body).ops, { insert: true, update: false, delete: false });
      const save = saver(env, 1, 'tambah');
      const upd = await save(b, csrf, [{ id: rows[0].pk, op: 'update', pk: rows[0].pk, rv: rows[0].rv, values: { JABATAN: 'X' } }]);
      assert.equal(upd.statusCode, 403);
      assert.match(JSON.parse(upd.body).error, /tidak berhak mengubah/);
      const del = await save(b, csrf, [{ id: rows[0].pk, op: 'delete', pk: rows[0].pk, rv: rows[0].rv }]);
      assert.equal(del.statusCode, 403);
   });

   test(':APEX$ROW_STATUS, conditions on row columns, error text with row values; validations change nothing', async () => {
      const b = new Browser(env);
      await b.login();
      const { csrf } = await open(env, b, '/1');
      const save = saver(env, 1, 'tambah');
      const deps = await db('select count(*)::int as n from demo_app.departemen');
      const r = await save(b, csrf, [
         { id: 'n1', op: 'insert', values: { NAMA: 'Murah', GAJI: '500000' } },
         { id: 'n2', op: 'insert', values: { NAMA: 'Kecil', JABATAN: 'staf', GAJI: '2000000' } },
         { id: 'n3', op: 'insert', values: { NAMA: 'Tanpa jabatan', GAJI: '2000000' } },   // condition false: regex skipped
         { id: 'n4', op: 'insert', values: { NAMA: 'Efek', GAJI: '2000000' } },
      ]);
      assert.equal(r.statusCode, 422, r.body);
      assert.deepEqual(listed(r.body).sort(), [
         'n1 GAJI: Gaji awal Murah minimal 1 juta.',
         'n2 JABATAN: Jabatan diawali huruf besar.',
         'n4 null: Nama Efek tidak boleh.',
      ]);
      assert.deepEqual(await db('select count(*)::int as n from demo_app.departemen'), deps, 'the inserts of the validation were rolled back');
      const ok = await save(b, csrf, [{ id: 'n3', op: 'insert', values: { NAMA: 'Tanpa jabatan', GAJI: '2000000' } }]);
      assert.equal(ok.statusCode, 200, ok.body);
      assert.deepEqual(await db('select count(*)::int as n from demo_app.departemen'), deps, 'a passing validation leaves nothing behind either');
   });

   test('no operation for this user: a plain report, no editing metadata, every change refused', async () => {
      const b = new Browser(env);
      await b.login('staf');
      const { body, csrf, rows } = await open(env, b, '/2');
      assert.equal(metaOf(body), null);
      assert.doesNotMatch(body, /data-grid-edit-tools|data-grid-add|data-grid-save/);
      assert.ok(rows.length > 0, 'the rows are still shown');
      assert.doesNotMatch(body, /class="r-req"/, 'no required marks on a grid nobody edits');
      const r = await saver(env, 2, 'baca')(b, csrf, [{ id: 'n1', op: 'insert', values: { NAMA: 'x' } }]);
      assert.equal(r.statusCode, 403);
   });
});
