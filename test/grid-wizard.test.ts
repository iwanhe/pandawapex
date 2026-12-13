import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { addDeveloper } from '../src/cli/commands.ts';
import { exportSpec } from '../src/spec/export.ts';
import { Browser, field, setup, type Env } from './helpers.ts';

// A2 sesi 3: the Create Page wizard (S07) builds an Interactive Grid page from a table, optionally with a detail grid
// on a table that refers to it (master-detail), and the Page Designer adds grid columns.

const PW = 'rahasia-123';

describe('create page wizard: interactive grid', () => {
   let env: Env;
   let dev: Browser;
   let csrf: string;
   const URL_NEW = '/builder/apps/emp/pages/new';
   const add = (form: Record<string, string>) => dev.post(URL_NEW, { __csrf: csrf, nav: '1', ...form });
   const spec = () => exportSpec(env.pool, env.ws, 'emp');

   before(async () => {
      env = await setup();
      await addDeveloper(env.pool, env.ws, 'admin', PW);
      dev = new Browser(env);
      const login = await dev.get('/builder/login');
      await dev.post('/builder/login', { __csrf: field(login.body, '__csrf') ?? '', workspace: env.ws, username: 'admin', password: PW, return: '/builder' });
      csrf = field((await dev.get('/builder')).body, '__csrf')!;
   });
   after(() => env?.close());

   test('the wizard offers Interactive Grid, and as detail only tables that refer to another table', async () => {
      const r = await dev.get(`${URL_NEW}?kind=grid`);
      assert.equal(r.statusCode, 200);
      assert.match(r.body, /name="kind" value="grid" aria-labelledby="kind-grid" aria-describedby="kind-grid-text" checked/);
      // each detail option says which tables it refers to, so the page offers it only for those (rpx.js)
      assert.match(r.body, /<option value="karyawan" data-refs="departemen">karyawan \(rujuk departemen\)<\/option>/);
      // the table/SQL choice belongs to report and cards (BUG-013: rpx.js only honoured it for report)
      assert.match(r.body, /data-show-for="report cards" data-source-choice/);
      assert.ok(!/<option value="departemen">departemen \(rujuk/.test(r.body), 'departemen refers to nothing');
      assert.ok(!/<option value="jabatan">jabatan \(rujuk/.test(r.body), 'jabatan is report only');
   });

   test('master-detail: departemen with karyawan; columns edited by their type, the link hidden and filled in', async () => {
      const r = await add({ kind: 'grid', name: 'Tim per departemen', page: '40', table: 'departemen', detail: 'karyawan' });
      assert.equal(r.statusCode, 303, r.body.slice(0, 800));
      assert.match((await dev.get('/builder/apps/emp')).body, /Halaman 40 \(Tim per departemen\) ditambahkan/);
      const s = await spec();
      const p = s.pages.find(x => x.page === 40)!;
      const [m, d] = p.regions!;
      assert.deepEqual([m.static_id, m.type, m.source, m.sort], ['grid_departemen', 'interactive_grid', { table: `${env.schema}.departemen` }, { column: 'NAMA' }]);
      // with a detail grid the master is named after its table, so the detail reads "Departemen: Gudang ..."
      assert.equal(m.title, 'Departemen');
      assert.deepEqual(m.columns, [
         { name: 'DEPTNO', label: 'Deptno', is_pk: true },
         { name: 'NAMA', label: 'Nama', edit: 'text', required: true },
         { name: 'LOKASI', label: 'Lokasi', edit: 'text', required: true },
      ]);
      assert.deepEqual([d.static_id, d.master, d.title], ['grid_karyawan', { region: 'grid_departemen', column: 'DEPTNO' }, 'Karyawan']);
      const cols = Object.fromEntries(d.columns!.map(c => [c.name, c]));
      assert.deepEqual(cols.DEPTNO, { name: 'DEPTNO', label: 'Departemen', hidden: true });
      assert.deepEqual(cols.GAJI, { name: 'GAJI', label: 'Gaji', edit: 'number', format: 'number', required: true });
      assert.deepEqual(cols.TGL_MASUK, { name: 'TGL_MASUK', label: 'Tgl masuk', edit: 'date' }, 'has a default: not required');
      assert.deepEqual(cols.AKTIF, { name: 'AKTIF', label: 'Aktif', edit: 'switch' });
      assert.equal(cols.STATUS_KERJA.edit, 'text');
      assert.deepEqual(s.navigation!.find(n => n.page === 40), { label: 'Tim per departemen', icon: 'table', page: 40 });

      // the generated page works for an application user: details of the first department, saved to it
      const u = new Browser(env);
      await u.login('iwan');
      const page = await u.open(`${env.base}/40`);
      assert.equal(page.statusCode, 200);
      assert.match(page.body, /data-grid="grid_karyawan"[^>]*data-grid-master="grid_departemen"/);
      assert.match(page.body, /Departemen: <strong>Gudang Bahan Baku<\/strong>|Departemen:\s*<strong>Gudang Bahan Baku/);
      const meta = JSON.parse(/data-grid="grid_karyawan"[\s\S]*?data-grid-meta>([^<]*)</.exec(page.body)![1]);
      const gudang = (await env.pool.query(`select deptno::text from ${env.schema}.departemen where nama = 'Gudang Bahan Baku'`)).rows[0].deptno;
      assert.equal(meta.master, gudang);
      const saved = await env.app.inject({
         method: 'POST', url: `${env.base}/40/region/grid_karyawan/grid`,
         payload: { __csrf: field(page.body, '__csrf'), master: meta.master, changes: [{ id: 'n1', op: 'insert', values: { NAMA: 'Dari Wizard', GAJI: '4000000' } }] },
         headers: { cookie: [...u.cookies].map(([k, v]) => `${k}=${v}`).join('; '), 'content-type': 'application/json' },
      });
      assert.equal(saved.statusCode, 200, saved.body);
      assert.deepEqual((await env.pool.query(`select deptno::text, aktif from ${env.schema}.karyawan where nama = 'Dari Wizard'`)).rows, [{ deptno: gudang, aktif: true }]);
   });

   test('a grid on its own: a foreign key becomes a list, shared with an equal list', async () => {
      const r = await add({ kind: 'grid', name: '', page: '41', table: 'karyawan' });
      assert.equal(r.statusCode, 303, r.body.slice(0, 800));
      const s = await spec();
      const p = s.pages.find(x => x.page === 41)!;
      assert.equal(p.name, 'Karyawan');
      assert.equal(p.regions!.length, 1);
      const dept = p.regions![0].columns!.find(c => c.name === 'DEPTNO')!;
      assert.equal(dept.edit, 'select');
      assert.match(String((s.lovs as Record<string, { sql?: string }>)[String(dept.lov)].sql), /from (\w+\.)?departemen order by 1/);
      // a list cell shows names: left aligned like text, numbers stay right aligned
      const u = new Browser(env);
      await u.login('iwan');
      const g = (await u.open(`${env.base}/41`)).body;
      assert.match(g, /<th scope="col" data-col-head="DEPTNO">|<th scope="col" aria-sort="[a-z]+" data-col-head="DEPTNO">/);
      assert.match(g, /<td data-col="DEPTNO" data-value="\d+">/);
      assert.match(g, /<td data-col="GAJI" data-value="[\d.]+" class="r-num">/);
      // a second grid on the same table reuses that list
      await add({ kind: 'grid', name: 'Karyawan lagi', page: '42', table: 'karyawan', nav: '' });
      const s2 = await spec();
      assert.equal(s2.pages.find(x => x.page === 42)!.regions![0].columns!.find(c => c.name === 'DEPTNO')!.lov, dept.lov);
   });

   test('refused with the reason: a detail that does not refer to the table, a report-only table, an unknown table', async () => {
      const before_ = (await spec()).pages.length;
      let r = await add({ kind: 'grid', name: 'Salah', page: '43', table: 'karyawan', detail: 'departemen' });
      assert.equal(r.statusCode, 422);
      assert.match(r.body, /departemen tidak punya foreign key ke primary key karyawan/);
      assert.match(r.body, /<option value="departemen" selected>|name="detail"/);
      r = await add({ kind: 'grid', name: 'Salah', page: '43', table: 'jabatan' });
      assert.equal(r.statusCode, 422);
      assert.match(r.body, /jabatan: /);
      r = await add({ kind: 'grid', name: 'Salah', page: '43', table: 'departemen', detail: 'tidak_ada' });
      assert.equal(r.statusCode, 422);
      assert.match(r.body, /Tabel &quot;tidak_ada&quot; tidak ada|Tabel "tidak_ada" tidak ada/);
      assert.equal((await spec()).pages.length, before_, 'nothing added');
   });

   test('Page Designer: "Kolom" on a grid adds the next table column, edited by its type', async () => {
      const designer = '/builder/apps/emp/pages/7';
      const d = await dev.get(designer);
      assert.equal(d.statusCode, 200, d.body.slice(0, 400));
      // a grid gets "Kolom" instead of "Item" and "Tombol"
      assert.match(d.body, /name="action" value="add_column"><input type="hidden" name="region" value="1">/);
      assert.ok(!/name="action" value="add_item"><input type="hidden" name="region" value="1">/.test(d.body));
      const r = await dev.post(designer, { __csrf: field(d.body, '__csrf')!, version: field(d.body, 'version')!, action: 'add_column', region: '1' });
      assert.equal(r.statusCode, 303, r.body.slice(0, 600));
      assert.equal(r.headers.location, `${designer}?node=column:1:7`);
      const cols = (await spec()).pages.find(x => x.page === 7)!.regions![1].columns!;
      assert.deepEqual(cols[7], { name: 'STATUS_KERJA', label: 'Status kerja', edit: 'text' });
      // the master settings are editable fields of the detail region
      const node = await dev.get(`${designer}?node=region:1`);
      assert.match(node.body, /Grid master/);
      assert.match(node.body, /value="grid_departemen"/);
      // page 40 (wizard) shows every column of departemen already
      const d40 = await dev.get('/builder/apps/emp/pages/40');
      const none = await dev.post('/builder/apps/emp/pages/40', { __csrf: field(d40.body, '__csrf')!, version: field(d40.body, 'version')!, action: 'add_column', region: '0' });
      // a message in the Page Designer, not an error page
      assert.equal(none.statusCode, 303, none.body.slice(0, 400));
      assert.equal(none.headers.location, '/builder/apps/emp/pages/40?node=region:0');
      assert.match((await dev.get(none.headers.location as string)).body, /Semua kolom tabel departemen sudah ada di grid ini/);
   });
});
