import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { addDeveloper, createWorkspace } from '../src/cli/commands.ts';
import { exportSpec } from '../src/spec/export.ts';
import { Browser, field, formFields, setup, type Env } from './helpers.ts';

// B5: Page Designer (recon S06, flow F03) and application properties (S13), on the example app "emp".

const PW = 'rahasia-123';

describe('page designer (B5)', () => {
   let env: Env;
   let dev: Browser;
   const P = (n: number) => `/builder/apps/emp/pages/${n}`;
   const spec = () => exportSpec(env.pool, env.ws, 'emp');
   /** open a component in the designer and post its editor form with some fields changed */
   async function edit(page: number, node: string, change: Record<string, string>) {
      const r = await dev.get(`${P(page)}?node=${node}`);
      assert.equal(r.statusCode, 200);
      const form = formFields(r.body.slice(r.body.indexOf('id="editor-title"') - 400));
      return dev.post(P(page), { ...form, node, action: 'save', ...change });
   }
   async function act(page: number, action: string, extra: Record<string, string> = {}) {
      const r = await dev.get(P(page));
      return dev.post(P(page), { __csrf: field(r.body, '__csrf')!, version: field(r.body, 'version')!, action, ...extra });
   }

   before(async () => {
      env = await setup();
      await addDeveloper(env.pool, env.ws, 'admin', PW);
      dev = new Browser(env);
      const page = await dev.get('/builder/login');
      await dev.post('/builder/login', { __csrf: field(page.body, '__csrf')!, workspace: env.ws, username: 'admin', password: PW, return: '/builder' });
   });
   after(() => env?.close());

   test('S06: the page as a tree, and a property editor generated from the spec schema', async () => {
      const home = await dev.get('/builder/apps/emp');
      assert.match(home.body, /href="\/builder\/apps\/emp\/pages\/2" aria-label="Ubah halaman 2/);
      assert.match(home.body, /href="\/builder\/apps\/emp\/properties"/);
      const r = await dev.get(P(2));
      assert.equal(r.statusCode, 200);
      assert.match(r.body, /<h1>Halaman 2: Form karyawan<\/h1>/);
      for (const n of ['region:0', 'item:0:1', 'button:0:2', 'validation:0', 'process:1', 'branch:0', 'computation:0']) assert.match(r.body, new RegExp(`\\?node=${n}"`), n);
      assert.match(r.body, /name="f\.mode"/);
      assert.doesNotMatch(r.body, /name="f\.regions"/, 'children are edited in the tree, not as a field');
      const item = await dev.get(`${P(2)}?node=item:0:1`);
      assert.match(item.body, /<span class="r-badge">Item<\/span> P2_NAMA/);
      assert.match(item.body, /name="f\.label" value="Nama lengkap"/);
      assert.match(item.body, /name="f\.source\.column" value="nama"/, 'small objects are flattened');
      assert.match(item.body, /<option value="text" selected>text<\/option>/);
      assert.match(item.body, /aria-current="true"><span class="r-tree__kind">Item<\/span> P2_NAMA/);
      // an unknown node falls back to the page
      assert.match((await dev.get(`${P(2)}?node=item:9:9`)).body, /<span class="r-badge">Halaman<\/span>/);
      assert.equal((await dev.get(P(77))).statusCode, 404);
   });

   test('F03: change an item, a YAML property and the page; the runtime follows', async () => {
      const r = await edit(2, 'item:0:1', { 'f.label': 'Nama sesuai KTP', 'f.help': 'Tanpa gelar.' });
      assert.equal(r.statusCode, 303, r.body.slice(0, 800));
      assert.equal(r.headers.location, `${P(2)}?node=item:0:1`);
      assert.match((await dev.get(String(r.headers.location))).body, /Item P2_NAMA disimpan/);
      const item = (await spec()).pages[1].regions![0].items![1];
      assert.equal(item.label, 'Nama sesuai KTP');
      assert.equal(item.help, 'Tanpa gelar.');
      assert.equal(item.max_length, 120, 'untouched properties stay');

      const cond = await edit(2, 'button:0:1', { 'f.condition': 'item_not_null: P2_EMPNO\n', 'f.confirm': 'Yakin hapus karyawan ini?' });
      assert.equal(cond.statusCode, 303, cond.body.slice(0, 800));
      assert.equal((await spec()).pages[1].regions![0].buttons![1].confirm, 'Yakin hapus karyawan ini?');

      const page = await edit(2, 'page', { 'f.dialog_size': 'lg', 'f.title': 'Data karyawan' });
      assert.equal(page.statusCode, 303);
      const p2 = (await spec()).pages[1];
      assert.equal(p2.dialog_size, 'lg');
      assert.equal(p2.regions!.length, 1, 'regions survive a page save');

      const u = new Browser(env);
      await u.login('iwan');
      const run = await u.get(`${env.base}/2`);
      assert.match(run.body, /Nama sesuai KTP/);
      assert.match(run.body, /Tanpa gelar\./);
   });

   test('F03: wrong values are refused with the reason and nothing is saved', async () => {
      const before = await spec();
      const yaml = await edit(2, 'button:0:1', { 'f.condition': 'item_not_null: [tidak ditutup' });
      assert.equal(yaml.statusCode, 422);
      assert.match(yaml.body, /Kondisi: YAML tidak valid/);
      const req = await edit(2, 'button:0:1', { 'f.label': '' });
      assert.match(req.body, /Label wajib diisi/);
      const int = await edit(2, 'item:0:1', { 'f.col_span': 'lebar' });
      assert.match(int.body, /harus bilangan bulat/);
      const bad = await edit(2, 'item:0:1', { 'f.name': 'P9_SALAH', 'f.col_span': '20' });
      assert.equal(bad.statusCode, 422);
      assert.match(bad.body, /Perubahan tidak dapat disimpan/);
      assert.match(bad.body, /value="P9_SALAH"/, 'what was typed is kept');
      const num = await edit(2, 'page', { 'f.page': '99' });
      assert.match(num.body, /Nomor halaman tidak bisa diubah di sini/);
      assert.deepEqual(await spec(), before);
   });

   /** the dynamic action form as the browser would post it (several chosen options in a multiple select = several values) */
   function daForm(body: string): Record<string, string | string[]> {
      const from = body.slice(body.indexOf('id="editor-title"') - 400);
      const out: Record<string, string | string[]> = { ...formFields(from) };
      for (const m of from.matchAll(/<select\b[^>]*name="([^"]*)"[^>]*\smultiple\b[^>]*>([\s\S]*?)<\/select>/g)) {
         out[m[1]] = [...m[2].matchAll(/<option value="([^"]*)" selected>/g)].map(x => x[1]);
      }
      delete out.yaml;
      return out;
   }
   const daPage = async () => (await spec()).pages.find(x => x.page === 2)!.dynamic_actions!;

   test('DA3: dynamic actions in the tree, edited with a form', async () => {
      const r = await dev.get(P(2));
      assert.match(r.body, /<span class="r-tree__group">Dynamic action<\/span>/);
      assert.match(r.body, /\?node=da:0"><span class="r-tree__kind">Dynamic action<\/span> magang_tanpa_keahlian <span class="r-muted">item berubah<\/span>/);
      assert.doesNotMatch(r.body, /name="f\.dynamic_actions"/, 'no longer a YAML box on the page node');
      const f = await dev.get(`${P(2)}?node=da:0`);
      assert.equal(f.statusCode, 200);
      assert.match(f.body, /<input class="r-input r-mono" id="da-name" name="da\.name" value="magang_tanpa_keahlian" required>/);
      assert.match(f.body, /<option value="change" selected>Item berubah<\/option>/);
      assert.match(f.body, /name="da\.items" multiple[^>]*>[\s\S]*?<option value="P2_STATUS_KERJA" selected>/);
      assert.match(f.body, /<option value="item_equals" selected>Item sama dengan<\/option>/);
      assert.match(f.body, /id="da-cond-value" name="da\.cond_value" value="MAGANG"/);
      assert.match(f.body, /<input type="hidden" name="a\.count" value="2">/);
      assert.match(f.body, /name="a\.1\.branch">[\s\S]*?<option value="else" selected>/);
      assert.match(f.body, /<textarea[^>]*name="yaml"[^>]*>name: magang_tanpa_keahlian/);
   });

   test('DA3: rows are added, moved and removed without saving; Simpan saves', async () => {
      const f = await dev.get(`${P(2)}?node=da:0`);
      const form = daForm(f.body);
      const added = await dev.post(P(2), { ...form, do: 'add' });
      assert.equal(added.statusCode, 200);
      assert.match(added.body, /name="a\.count" value="3"/);
      assert.match(added.body, /id="a-2-action" name="a\.2\.action" data-da-type autofocus>/, 'focus on the new row');
      assert.equal((await daPage())[0].actions!.length, 1, 'nothing saved yet');
      const three = daForm(added.body);
      const moved = await dev.post(P(2), { ...three, 'a.2.action': 'disable', 'a.2.items': ['P2_JABATAN'], 'a.2.branch': 'else', do: 'up:2' });
      assert.equal(moved.statusCode, 200);
      assert.match(moved.body, /id="a-1-action" name="a\.1\.action" data-da-type autofocus><option value="show">Tampilkan<\/option><option value="hide">Sembunyikan<\/option><option value="enable">Aktifkan<\/option><option value="disable" selected>/);
      const saved = await dev.post(P(2), { ...daForm(moved.body), 'da.cond_value': 'KONTRAK', 'a.1.value': 'diabaikan', do: 'save' });
      assert.equal(saved.statusCode, 303, saved.body.slice(0, 1500));
      const da = (await daPage())[0];
      assert.deepEqual(da.when, { item_equals: { item: 'P2_STATUS_KERJA', value: 'KONTRAK' } });
      assert.deepEqual(da.actions, [{ action: 'hide', items: ['P2_KEAHLIAN'] }]);
      assert.deepEqual(da.else, [{ action: 'disable', items: ['P2_JABATAN'] }, { action: 'show', items: ['P2_KEAHLIAN'] }], 'value does not apply to disable: dropped');
      const removed = await dev.post(P(2), { ...daForm((await dev.get(`${P(2)}?node=da:0`)).body), do: 'del:1' });
      assert.match(removed.body, /name="a\.count" value="2"/);
      assert.match(removed.body, /id="da-add" name="do" value="add" autofocus>/);
   });

   test('DA3: the form checks what it can and the import checks the rest; nothing is saved', async () => {
      const before = await daPage();
      const form = daForm((await dev.get(`${P(2)}?node=da:0`)).body);
      const empty = await dev.post(P(2), { ...form, 'da.name': ' ', 'da.event': 'click', 'da.button': '', do: 'save' });
      assert.equal(empty.statusCode, 422);
      assert.match(empty.body, /Nama wajib diisi\./);
      assert.match(empty.body, /Pilih tombolnya\./);
      assert.match(empty.body, /id="da-name" name="da\.name" value="" required aria-invalid="true"/);
      const submitButton = await dev.post(P(2), { ...form, 'da.event': 'click', 'da.button': 'SIMPAN', do: 'save' });
      assert.equal(submitButton.statusCode, 422);
      assert.match(submitButton.body, /button SIMPAN must have action defined_by_da/);
      // the spec checks speak English (same as `rpx app check`): the builder explains that, with the common terms
      assert.match(submitButton.body, /<details class="r-problems__terms"><summary>Arti istilah dalam pesan<\/summary>/);
      assert.match(submitButton.body, /<code>is not an item on page N<\/code>/);
      assert.match(submitButton.body, /<option value="click" selected>/, 'what was typed stays');
      const noRows = await dev.post(P(2), { ...form, 'a.count': '0', do: 'save' });
      assert.match(noRows.body, /Tambahkan minimal satu aksi\./);
      assert.deepEqual(await daPage(), before);
   });

   test('DA4: two developers change the same dynamic action: the second save is refused and keeps what was typed', async () => {
      const first = daForm((await dev.get(`${P(2)}?node=da:0`)).body);
      const second = daForm((await dev.get(`${P(2)}?node=da:0`)).body);
      const ok = await dev.post(P(2), { ...first, 'da.cond_value': 'TETAP', do: 'save' });
      assert.equal(ok.statusCode, 303, ok.body.slice(0, 800));
      const late = await dev.post(P(2), { ...second, 'da.name': 'nama_dari_tab_lain', do: 'save' });
      assert.equal(late.statusCode, 409);
      assert.match(late.body, /Aplikasi sudah diubah di tab lain atau oleh developer lain/);
      assert.match(late.body, /id="da-name" name="da\.name" value="nama_dari_tab_lain"/, 'the form keeps what was typed');
      assert.deepEqual((await daPage())[0].when, { item_equals: { item: 'P2_STATUS_KERJA', value: 'TETAP' } }, 'the first save stays');
      // after the warning the form carries the new version: saving again overwrites on purpose
      const again = await dev.post(P(2), { ...daForm(late.body), do: 'save' });
      assert.equal(again.statusCode, 303, again.body.slice(0, 800));
      assert.equal((await daPage())[0].name, 'nama_dari_tab_lain');
   });

   test('DA3: edit as YAML; add and delete a dynamic action from the tree', async () => {
      const form = daForm((await dev.get(`${P(2)}?node=da:0`)).body);
      const broken = await dev.post(P(2), { ...form, yaml: 'name: [', do: 'save_yaml' });
      assert.equal(broken.statusCode, 422);
      assert.match(broken.body, /YAML tidak valid/);
      const good = await dev.post(P(2), { ...form, do: 'save_yaml',
         yaml: 'name: lewat_yaml\nevent: page_load\nactions:\n  - { action: hide, items: [P2_KEAHLIAN], on_load: true }\n' });
      assert.equal(good.statusCode, 303, good.body.slice(0, 1500));
      assert.deepEqual((await daPage())[0], { name: 'lewat_yaml', event: 'page_load', actions: [{ action: 'hide', items: ['P2_KEAHLIAN'] }] });

      const add = await act(2, 'add_da');
      assert.equal(add.statusCode, 303, add.body.slice(0, 600));
      assert.match(String(add.headers.location), /\?node=da:2$/);
      const das = await daPage();
      assert.deepEqual(das[2], { name: 'da_1', event: 'page_load', actions: [{ action: 'show', regions: [(await spec()).pages.find(x => x.page === 2)!.regions![0].static_id] }] });
      const node = await dev.get(`${P(2)}?node=da:2`);
      const del = await dev.post(P(2), { __csrf: field(node.body, '__csrf')!, version: field(node.body, 'version')!, action: 'delete', node: 'da:2' });
      assert.equal(del.statusCode, 303);
      assert.equal((await daPage()).length, 2);
   });

   test('F03: add, reorder and delete components', async () => {
      const n = (await spec()).pages[2].regions!.length;   // a new region goes after the existing ones
      const add = await act(3, 'add_region');
      assert.equal(add.statusCode, 303, add.body.slice(0, 600));
      assert.equal(add.headers.location, `${P(3)}?node=region:${n}`);
      assert.match((await dev.get(String(add.headers.location))).body, /Region Region baru ditambahkan/);
      const item = await act(3, 'add_item', { region: String(n) });
      assert.equal(item.headers.location, `${P(3)}?node=item:${n}:0`);
      assert.equal((await spec()).pages[2].regions![n].items![0].name, 'P3_ITEM_1');
      await act(3, 'add_button', { region: String(n) });
      await act(3, 'add_validation');
      await act(3, 'add_process');
      await act(3, 'add_branch');
      let p3 = (await spec()).pages[2];
      assert.deepEqual([p3.regions![n].buttons![0].name, p3.validations![0].name, p3.processes![0].name, p3.branches![0].page], ['TOMBOL_1', 'validasi_1', 'proses_1', 3]);

      const up = await act(3, 'up', { node: `region:${n}` });
      assert.equal(up.headers.location, `${P(3)}?node=region:${n - 1}`);
      p3 = (await spec()).pages[2];
      assert.equal(p3.regions![n - 1].static_id, 'region_1');
      const down = await act(3, 'down', { node: `region:${n - 1}` });
      assert.equal(down.headers.location, `${P(3)}?node=region:${n}`);

      for (const node of ['branch:0', 'process:0', 'validation:0', `region:${n}`]) {
         const d = await act(3, 'delete', { node });
         assert.equal(d.statusCode, 303, `${node} ${d.body.slice(0, 400)}`);
      }
      p3 = (await spec()).pages[2];
      assert.equal(p3.regions!.length, n);
      assert.equal(p3.validations, undefined);
      // a computation needs an item to point at
      assert.equal((await act(3, 'add_computation')).statusCode, 400);
   });

   test('F03: deleting something still referenced is refused and explained', async () => {
      // the IR on page 1 links to P2_EMPNO; removing that item breaks the link
      const d = await act(2, 'delete', { node: 'item:0:0' });
      assert.equal(d.statusCode, 422);
      assert.match(d.body, /Item P2_EMPNO tidak dihapus/);
      assert.ok((await spec()).pages[1].regions![0].items!.some(i => i.name === 'P2_EMPNO'));
   });

   test('two developers: the second save is refused, not merged blindly', async () => {
      const other = new Browser(env);
      const lp = await other.get('/builder/login');
      await other.post('/builder/login', { __csrf: field(lp.body, '__csrf')!, workspace: env.ws, username: 'admin', password: PW, return: '/builder' });
      const mine = await dev.get(`${P(2)}?node=item:0:2`);
      const theirs = await other.get(`${P(2)}?node=item:0:2`);
      const f1 = formFields(mine.body.slice(mine.body.indexOf('id="editor-title"') - 400));
      const f2 = formFields(theirs.body.slice(theirs.body.indexOf('id="editor-title"') - 400));
      assert.equal((await dev.post(P(2), { ...f1, node: 'item:0:2', action: 'save', 'f.label': 'Jabatan (A)' })).statusCode, 303);
      const late = await other.post(P(2), { ...f2, node: 'item:0:2', action: 'save', 'f.label': 'Jabatan (B)' });
      assert.equal(late.statusCode, 409);
      assert.match(late.body, /Aplikasi sudah diubah di tab lain atau oleh developer lain/);
      assert.match(late.body, /value="Jabatan \(B\)"/);
      assert.equal((await spec()).pages[1].regions![0].items![2].label, 'Jabatan (A)');
   });

   test('delete a page: confirmation, home page and references', async () => {
      const home = await dev.get(P(1));
      assert.match(home.body, /Halaman ini adalah beranda aplikasi/);
      const t = async (n: number) => { const r = await dev.get(P(n)); return { __csrf: field(r.body, '__csrf')!, version: field(r.body, 'version')! }; };
      assert.equal((await dev.post(`${P(1)}/delete`, { ...(await t(1)), confirm: '1' })).statusCode, 422);
      const linked = await dev.post(`${P(2)}/delete`, { ...(await t(2)), confirm: '2' });
      assert.equal(linked.statusCode, 422);
      assert.match(linked.body, /Halaman tidak dihapus karena masih dirujuk/);
      const wrong = await dev.post(`${P(3)}/delete`, { ...(await t(3)), confirm: '33' });
      assert.match(wrong.body, /Ketik nomor halaman/);
      // a new blank page can go
      const np = await dev.get('/builder/apps/emp/pages/new');
      await dev.post('/builder/apps/emp/pages/new', { __csrf: field(np.body, '__csrf')!, kind: 'blank', name: 'Sementara', page: '50' });
      const ok = await dev.post(`${P(50)}/delete`, { ...(await t(50)), confirm: '50' });
      assert.equal(ok.statusCode, 303);
      assert.ok(!(await spec()).pages.some(p => p.page === 50));
      assert.match((await dev.get('/builder/apps/emp')).body, /Halaman 50 \(Sementara\) dihapus/);
   });

   test('S13: application properties', async () => {
      const r = await dev.get('/builder/apps/emp/properties');
      assert.equal(r.statusCode, 200);
      assert.match(r.body, /name="f\.name" value="Data Karyawan"/);
      assert.match(r.body, /COMPANY: KCSI/, 'substitutions as YAML');
      assert.doesNotMatch(r.body, /name="f\.app"/);
      assert.doesNotMatch(r.body, /name="f\.pages"/);
      const form = formFields(r.body);
      const ok = await dev.post('/builder/apps/emp/properties', { ...form, 'f.name': 'Data Karyawan KCSI', 'f.substitutions': 'COMPANY: KCSI\nKOTA: Kudus' });
      assert.equal(ok.statusCode, 303, ok.body.slice(0, 600));
      const s = await spec();
      assert.equal(s.name, 'Data Karyawan KCSI');
      assert.deepEqual(s.substitutions, { COMPANY: 'KCSI', KOTA: 'Kudus' });
      assert.equal(s.pages.length, 12, 'pages are untouched');
      const bad = await dev.post('/builder/apps/emp/properties', { ...formFields((await dev.get('/builder/apps/emp/properties')).body), 'f.home_page': '404' });
      assert.equal(bad.statusCode, 422);
      assert.match(bad.body, /Perubahan tidak dapat disimpan/);
      assert.equal((await spec()).home_page, 1);
      const stale = await dev.post('/builder/apps/emp/properties', { ...form, 'f.name': 'Lama' });
      assert.equal(stale.statusCode, 409);
   });

   test('BUG-020: saving the application properties keeps the JavaScript file, and multi-line text stays multi-line', async () => {
      const js = (await spec()).javascript!;
      assert.ok(js.split('\n').length > 5, 'emp has a JavaScript file of several lines');
      const r = await dev.get('/builder/apps/emp/properties');
      assert.doesNotMatch(r.body, /name="f\.javascript"/, 'edited on its own page');
      const ok = await dev.post('/builder/apps/emp/properties', formFields(r.body));
      assert.equal(ok.statusCode, 303, ok.body.slice(0, 600));
      assert.equal((await spec()).javascript, js);
      // an <input> would drop the line break in the browser: text that has one is edited in a <textarea>
      const set = await edit(2, 'item:0:1', { 'f.help': 'Baris satu.\r\nBaris dua.' });
      assert.equal(set.statusCode, 303, set.body.slice(0, 600));
      assert.match((await dev.get(`${P(2)}?node=item:0:1`)).body, /<textarea[^>]* name="f\.help"[^>]*>Baris satu\.\nBaris dua\.<\/textarea>/);
   });

   test('BUG-011: text typed in the designer is stored with \\n line ends, not the \\r\\n a browser sends', async () => {
      // browsers send every textarea with CRLF line ends; stored as such, the export turns each block into a quoted \r string
      const code = 'update karyawan\r\n   set jabatan = jabatan\r\n where empno = :P4_EMPNO::int;\r\n';
      const saved = await edit(4, 'process:0', { 'f.code': code });
      assert.equal(saved.statusCode, 303, saved.body.slice(0, 800));
      const proc = (await spec()).pages.find(x => x.page === 4)!.processes![0];
      assert.equal(proc.code, code.replace(/\r\n/g, '\n'));
      const form = daForm((await dev.get(`${P(4)}?node=da:0`)).body);
      const da = await dev.post(P(4), { ...form, 'a.0.code': 'begin\r\n   perform 1;\r\nend;', do: 'save' });
      assert.equal(da.statusCode, 303, da.body.slice(0, 800));
      const yaml = await dev.post(P(4), { ...daForm((await dev.get(`${P(4)}?node=da:0`)).body), do: 'save_yaml',
         yaml: (await dev.get(`${P(4)}?node=da:0`)).body.match(/<textarea[^>]*id="da-yaml"[^>]*>([^<]*)</)![1]
            .replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\n/g, '\r\n') });
      assert.equal(yaml.statusCode, 303, yaml.body.slice(0, 800));
      const da0 = (await spec()).pages.find(x => x.page === 4)!.dynamic_actions![0].actions![0];
      assert.equal(da0.code?.trimEnd(), 'begin\n   perform 1;\nend;');
      assert.doesNotMatch(String(da0.code), /\r/);
      const out = await dev.get('/builder/apps/emp/export');
      assert.doesNotMatch(out.body, /\\r/, 'the export has no quoted \\r strings');
   });

   test('A1: a cards region shows its display as separate fields; cards per row is a choice; entries are YAML', async () => {
      const r = await dev.get(`${P(5)}?node=region:0`);
      assert.equal(r.statusCode, 200);
      assert.match(r.body, /<option value="cards" selected>cards<\/option>/);
      for (const k of ['title', 'subtitle', 'body', 'badge', 'meta', 'icon', 'initials']) assert.match(r.body, new RegExp(`name="f\\.display\\.${k}"`), k);
      assert.match(r.body, /<textarea[^>]*name="f\.display\.link"/, 'the link is YAML');
      assert.match(r.body, /<select class="r-input" id="f-display-per_row" name="f\.display\.per_row"[^>]*><option value="">\(bawaan\)<\/option><option value="1">1<\/option><option value="2">2<\/option><option value="3" selected>3<\/option>/);
      const saved = await edit(5, 'region:0', { 'f.display.per_row': '2', 'f.display.meta': '#LOKASI#', 'f.display.link': 'page: 1' });
      assert.equal(saved.statusCode, 303, saved.body.slice(0, 800));
      const reg = (await spec()).pages.find(x => x.page === 5)!.regions![0]!;
      assert.equal(reg.display!.per_row, 2, 'stored as a number');
      assert.equal(reg.display!.meta, '#LOKASI#');
      assert.deepEqual(reg.display!.link, { page: 1 });
      const bad = await edit(5, 'region:0', { 'f.display.title': '', 'f.display.per_row': '9' });
      assert.equal(bad.statusCode, 422);
      assert.match(bad.body, /Kartu per baris: pilihan tidak dikenal/);
      const list = await dev.get(`${P(5)}?node=region:2`);
      assert.match(list.body, /<textarea[^>]*name="f\.entries"[^>]*>- label: Daftar karyawan/);
   });

   test('A1 sesi 2: region selector regions as YAML, mode as a choice; dynamic content code as a code field', async () => {
      const regs = (await spec()).pages.find(x => x.page === 5)!.regions!;
      const sel = regs.findIndex(r => r.static_id === 'rincian');
      const dyn = regs.findIndex(r => r.static_id === 'sorotan');
      const r = await dev.get(`${P(5)}?node=region:${sel}`);
      assert.match(r.body, /<option value="region_selector" selected>region_selector<\/option>/);
      assert.match(r.body, /<textarea[^>]*name="f\.regions"[^>]*>- per_jabatan\n- sorotan<\/textarea>/);
      assert.match(r.body, /name="f\.mode"[^>]*><option value="">\(bawaan\)<\/option><option value="tabs">tabs<\/option><option value="scroll">scroll<\/option>/);
      assert.match(r.body, /Region yang ditampilkan/);
      // swap the tabs; a region that is not on the page is refused with the reason
      const saved = await edit(5, `region:${sel}`, { 'f.regions': '[sorotan, per_jabatan]', 'f.remember': 'false' });
      assert.equal(saved.statusCode, 303, saved.body.slice(0, 800));
      const after = (await spec()).pages.find(x => x.page === 5)!.regions![sel];
      assert.deepEqual([after.regions, after.remember], [['sorotan', 'per_jabatan'], false]);
      const bad = await edit(5, `region:${sel}`, { 'f.regions': '[sorotan, tidak_ada]' });
      assert.equal(bad.statusCode, 422);
      assert.match(bad.body, /regions names tidak_ada, which is not a region on this page/);
      const d = await dev.get(`${P(5)}?node=region:${dyn}`);
      assert.match(d.body, /<textarea class="r-input r-mono r-prop-code"[^>]*name="f\.source\.plpgsql"[^>]*>declare/);
      assert.match(d.body, /rpx_rt\.esc\(nilai\)/, 'the help names the escape function');
   });

   test('a process, a grid validation and a detail grid pick their region from the page instead of typing it', async () => {
      const p6 = (await spec()).pages.find(x => x.page === 6)!;
      const proc = p6.processes!.findIndex(x => x.region === 'grid_karyawan');
      const r = await dev.get(`${P(6)}?node=process:${proc}`);
      assert.match(r.body, /<select class="r-input" id="f-region" name="f\.region"[^>]*><option value="">\(tidak ada\)<\/option><option value="grid_karyawan" selected>grid_karyawan \(/);
      assert.doesNotMatch(r.body, /<input class="r-input" id="f-region"/);
      // a region that is gone stays selectable, marked, so saving keeps it and the check names it
      const p7 = (await spec()).pages.find(x => x.page === 7)!;
      const det = p7.regions!.findIndex(x => x.static_id === 'grid_tim');
      const m = await dev.get(`${P(7)}?node=region:${det}`);
      assert.match(m.body, /name="f\.master\.region"[^>]*><option value="">\(tidak ada\)<\/option><option value="grid_departemen" selected>/);
      assert.doesNotMatch(m.body, /<option value="grid_tim"/, 'a grid is not its own master');
      const saved = await edit(6, `process:${proc}`, { 'f.region': 'grid_karyawan' });
      assert.equal(saved.statusCode, 303, saved.body.slice(0, 800));
   });

   test('B3: a faceted search picks the region it filters from the page; facets are YAML; a wrong facet is refused', async () => {
      const regs = (await spec()).pages.find(x => x.page === 8)!.regions!;
      const fs = regs.findIndex(r => r.static_id === 'saring');
      const r = await dev.get(`${P(8)}?node=region:${fs}`);
      assert.match(r.body, /<option value="faceted_search" selected>faceted_search<\/option>/);
      assert.match(r.body, /name="f\.filtered_region"[^>]*><option value="">\(tidak ada\)<\/option><option value="hasil_cari" selected>hasil_cari \(/);
      assert.doesNotMatch(r.body, /<option value="saring"/, 'a faceted search does not filter itself');
      assert.match(r.body, /<textarea[^>]*name="f\.facets"[^>]*>- name: P8_CARI/);
      assert.match(r.body, /Region yang disaring/);
      const bad = await edit(8, `region:${fs}`, { 'f.facets': '[{ name: P8_X, type: checkbox }]' });
      assert.equal(bad.statusCode, 422);
      assert.match(bad.body, /facet P8_X: a checkbox facet needs column/);
   });

   test('A2 sesi 1: a grid column shows how its cell is edited; a select without a list is refused', async () => {
      const r = await dev.get(`${P(6)}?node=column:0:3`);
      assert.equal(r.statusCode, 200);
      assert.match(r.body, /Cara mengedit sel \(grid\)/);
      assert.match(r.body, /<select[^>]*name="f\.edit"[^>]*>[\s\S]*?<option value="select" selected>select<\/option>/);
      assert.match(r.body, /<textarea[^>]*name="f\.lov"[^>]*>DEPARTEMEN<\/textarea>/);
      const bad = await edit(6, 'column:0:3', { 'f.lov': '' });
      assert.equal(bad.statusCode, 422);
      assert.match(bad.body, /edit select needs lov/);
      const ok = await edit(6, 'column:0:2', { 'f.max_length': '60' });
      assert.equal(ok.statusCode, 303, ok.body.slice(0, 600));
      assert.equal((await spec()).pages.find(x => x.page === 6)!.regions![0].columns![2].max_length, 60);
   });

   test('after all the edits, export and import still round-trip', async () => {
      const a = await spec();
      const t = await dev.get('/builder/apps/emp/export');
      const imp = await dev.get('/builder/apps/import');
      await dev.post('/builder/apps/import', { __csrf: field(imp.body, '__csrf')!, spec: t.body, replace: '1' });
      assert.deepEqual(await spec(), a);
   });

   test('other workspaces and missing tokens', async () => {
      await createWorkspace(env.pool, 'lain', ['lain_app']);
      await addDeveloper(env.pool, 'lain', 'admin', PW);
      const b = new Browser(env);
      const lp = await b.get('/builder/login');
      await b.post('/builder/login', { __csrf: field(lp.body, '__csrf')!, workspace: 'lain', username: 'admin', password: PW, return: '/builder' });
      assert.equal((await b.get(P(2))).statusCode, 404);
      assert.equal((await b.get('/builder/apps/emp/properties')).statusCode, 404);
      assert.equal((await dev.post(P(2), { action: 'add_region' })).statusCode, 403);
   });
});
