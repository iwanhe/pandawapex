import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { addDeveloper, importApp } from '../src/cli/commands.ts';
import { Browser, field, setup, type Env } from './helpers.ts';

// Saved reports of an interactive report (padanan APEX Saved Reports): private per user (one may open on sign-in),
// public (only for users the region allows), the primary report (developers), and choosing the columns shown.
// Example app: page 1, region daftar, public reports for pengelola_sdm (group SDM: iwan, staf; not tamu).

const PW = 'rahasia-123';
let env: Env;
before(async () => {
   env = await setup();
   await addDeveloper(env.pool, env.ws, 'admin', PW);
});
after(async () => { await env?.close(); });

const rowsOf = (body: string) => (body.match(/<tr>/g) ?? []).length - 1;  // minus the header row
const heads = (body: string) => [...body.matchAll(/<th scope="col"[^>]*>(?:<a [^>]*>)?([^<]+)/g)].map(m => m[1]);
const url = (q = '') => `${env.base}/1${q}`;
const action = () => `${env.base}/1/region/daftar/report`;

async function user(name = 'iwan') {
   const b = new Browser(env);
   await b.login(name);
   await b.open(url('?daftar__reset=1'));
   return b;
}
async function act(b: Browser, form: Record<string, string>) {
   const page = await b.open(url());
   const r = await b.post(action(), { __csrf: field(page.body, '__csrf')!, ...form });
   assert.equal(r.statusCode, 303, r.body);
   assert.match(String(r.headers.location), /\/1#daftar$/);
   return b.open(url());
}
const idOf = async (name: string) =>
   (await env.pool.query('select id from rpx.saved_reports where name = $1', [name])).rows[0]?.id as string;

describe('saved reports', () => {
   test('a private report keeps search, filters, sort and columns; it can open on sign-in; others never see it', async () => {
      const b = await user();
      await b.open(url('?daftar__fc=GAJI&daftar__fo=ge&daftar__fv=10000000'));
      await b.open(url('?daftar__sort=NAMA&daftar__dir=desc'));
      await b.open(url('?daftar__cols=1&daftar__col=NAMA&daftar__col=GAJI'));
      const r = await act(b, { action: 'save', name: 'Gaji tinggi', kind: 'private', default: 'Y' });
      assert.match(r.body, /Laporan pribadi “Gaji tinggi” disimpan\./);
      assert.match(r.body, /Laporan: Gaji tinggi/);
      assert.equal(rowsOf(r.body), 3);
      const row = (await env.pool.query("select kind, owner_name, is_default, settings from rpx.saved_reports where name = 'Gaji tinggi'")).rows[0];
      assert.deepEqual([row.kind, row.owner_name, row.is_default], ['private', 'iwan', true]);
      assert.deepEqual(row.settings.cols, ['NAMA', 'GAJI']);
      assert.deepEqual(row.settings.sort, { col: 'NAMA', dir: 'desc' });

      // a new session of iwan starts on it; the success message was shown once only
      const again = new Browser(env);
      await again.login();
      const p = await again.open(url());
      assert.equal(rowsOf(p.body), 3);
      assert.deepEqual(heads(p.body), ['Nama', 'Gaji (Rp)']);
      assert.doesNotMatch(p.body, /disimpan\./);

      // staf starts on the primary report and cannot open iwan's, even by its id
      const staf = await user('staf');
      const s = await staf.open(url());
      assert.equal(rowsOf(s.body), 5);
      assert.doesNotMatch(s.body, /Gaji tinggi/);
      const foreign = await staf.open(url(`?daftar__rpt=${await idOf('Gaji tinggi')}`));
      assert.match(foreign.body, /Laporan itu tidak ditemukan atau bukan untuk Anda\./);
      assert.equal(rowsOf(foreign.body), 5);
      const del = await act(staf, { action: 'delete', report: await idOf('Gaji tinggi') });
      assert.match(del.body, /bukan milik Anda/);
      assert.ok(await idOf('Gaji tinggi'), 'still there');
   });

   test('open a report, change it, Atur ulang goes back to its saved settings, rename, duplicate names, delete', async () => {
      const b = await user();
      await b.open(url('?daftar__q=sri'));
      await act(b, { action: 'save', name: 'Cari Sri', kind: 'private' });
      const id = await idOf('Cari Sri');
      await b.open(url('?daftar__rpt='));                       // back to the primary report
      assert.equal(rowsOf((await b.open(url())).body), 5);
      let p = await b.open(url(`?daftar__rpt=${id}`));
      assert.equal(rowsOf(p.body), 1);
      assert.match(p.body, /<option value="[^"]+" selected>Cari Sri/);
      assert.doesNotMatch(p.body, /<input[^>]* name="id"/, "a field named id hides form.id from the page script");
      await b.open(url('?daftar__rf=-1'));                     // remove the search: 5 rows, still on the report
      p = await b.open(url('?daftar__reset=1'));
      assert.equal(rowsOf(p.body), 1, 'reset = the report as saved');

      // change it: search for yusuf instead, save the change
      await b.open(url('?daftar__q=yusuf'));
      p = await act(b, { action: 'update', report: id });
      assert.match(p.body, /Perubahan laporan “Cari Sri” disimpan\./);
      assert.equal((await env.pool.query('select settings from rpx.saved_reports where id = $1', [id])).rows[0].settings.q, 'yusuf');

      await act(b, { action: 'save', name: 'Lain', kind: 'private' });
      p = await act(b, { action: 'save', name: 'cari sri', kind: 'private' });
      assert.match(p.body, /Sudah ada laporan pribadi bernama “cari sri”/);
      p = await act(b, { action: 'rename', report: id, name: 'lain' });
      assert.match(p.body, /Sudah ada laporan pribadi bernama “lain”/);
      p = await act(b, { action: 'rename', report: id, name: 'Cari Yusuf' });
      assert.match(p.body, /Laporan “Cari Sri” sekarang bernama “Cari Yusuf”\./);
      p = await act(b, { action: 'save', name: '   ', kind: 'private' });
      assert.match(p.body, /Isi nama laporan/);

      await b.open(url(`?daftar__rpt=${id}`));
      p = await act(b, { action: 'delete', report: id });
      assert.match(p.body, /Laporan “Cari Yusuf” dihapus\./);
      assert.equal(rowsOf(p.body), 5, 'the deleted report was open: back to the primary report');
      assert.doesNotMatch(p.body, /Laporan: /);
   });

   test('public reports: only for users the region allows; everyone can open them; only the owner changes them', async () => {
      const staf = await user('staf');
      await staf.open(url('?daftar__fc=STATUS&daftar__fo=eq&daftar__fv=Aktif'));
      let p = await act(staf, { action: 'save', name: 'Karyawan aktif', kind: 'public' });
      assert.match(p.body, /Laporan publik “Karyawan aktif” disimpan\./);
      const id = await idOf('Karyawan aktif');

      const tamu = await user('tamu');
      p = await tamu.open(url());
      assert.match(p.body, /<optgroup label="Publik"><option value="[^"]+">Karyawan aktif · staf/);
      assert.doesNotMatch(p.body, /name="kind" value="public"/, 'tamu is not offered a public report');
      p = await act(tamu, { action: 'save', name: 'Punya tamu', kind: 'public' });
      assert.match(p.body, /Anda tidak berhak menyimpan laporan publik di sini\./);
      p = await act(tamu, { action: 'update', report: id });
      assert.match(p.body, /bukan milik Anda/);
      p = await tamu.open(url(`?daftar__rpt=${id}`));
      assert.match(p.body, /Laporan: Karyawan aktif/);

      const iwan = await user();
      assert.match((await iwan.open(url())).body, /Karyawan aktif/);
      p = await act(iwan, { action: 'rename', report: id, name: 'Diambil alih' });
      assert.match(p.body, /bukan milik Anda/);
      p = await act(staf, { action: 'delete', report: id });
      assert.match(p.body, /dihapus\./);
   });

   test('the primary report is set by a developer of the workspace and is where everyone starts', async () => {
      const iwan = await user();
      let p = await act(iwan, { action: 'save', kind: 'primary', name: 'x' });
      assert.match(p.body, /Anda tidak berhak menyimpan laporan utama di sini\./);

      const dev = new Browser(env);
      const login = await dev.get('/builder/login');
      await dev.post('/builder/login', { __csrf: field(login.body, '__csrf') ?? '', workspace: env.ws, username: 'admin', password: PW, return: '/builder' });
      await dev.get('/builder');
      await dev.login();
      await dev.open(url('?daftar__reset=1'));
      await dev.open(url('?daftar__sort=GAJI&daftar__dir=desc'));
      await dev.open(url('?daftar__cols=1&daftar__col=NAMA&daftar__col=JABATAN&daftar__col=GAJI'));
      p = await dev.open(url());
      assert.match(p.body, /name="kind" value="primary"/);
      p = await act(dev, { action: 'save', kind: 'primary', name: '' });
      assert.match(p.body, /Laporan utama disimpan\./);

      const staf = new Browser(env);
      await staf.login('staf');
      p = await staf.open(url());
      assert.deepEqual(heads(p.body), ['Nama', 'Jabatan', 'Gaji (Rp)']);
      assert.match(p.body, /<td>Sri Wahyuni</, 'highest salary first');

      // a user's own default report still comes first
      const iwan2 = new Browser(env);
      await iwan2.login();
      assert.equal(rowsOf((await iwan2.open(url())).body), 3, 'iwan opens his default report (Gaji tinggi)');

      // deleting the primary report: back to the spec's settings
      const primary = (await env.pool.query("select id from rpx.saved_reports where kind = 'primary'")).rows[0].id;
      p = await act(dev, { action: 'delete', report: primary });
      assert.match(p.body, /Laporan utama dihapus\./);
      const fresh = new Browser(env);
      await fresh.login('staf');
      assert.equal(heads((await fresh.open(url())).body).length, 7);
   });

   test('choosing columns: shown, searched and downloaded; at least one; all again', async () => {
      const b = await user('staf');
      let p = await b.open(url('?daftar__cols=1&daftar__col=NAMA&daftar__col=JABATAN&daftar__col=BUKAN'));
      assert.deepEqual(heads(p.body), ['Nama', 'Jabatan']);
      assert.match(p.body, /Kolom: 2 dari 7/);
      assert.match(p.body, /name="daftar__col" value="NAMA" form="ir-daftar-k" checked/);
      const csv = (await b.get(`${env.base}/1/region/daftar/download?format=csv`)).body;
      assert.equal(csv.replace(/^\uFEFF/, '').split('\r\n')[0], 'Nama,Jabatan');
      p = await b.open(url('?daftar__q=14500000'));
      assert.match(p.body, /Tidak ada data yang cocok/, 'search covers the columns shown only (the salary is not shown)');
      await b.open(url('?daftar__rf=-1'));
      p = await b.open(url('?daftar__cols=1'));
      assert.match(p.body, /Pilih minimal satu kolom untuk ditampilkan\./);
      assert.deepEqual(heads(p.body), ['Nama', 'Jabatan']);
      p = await b.open(url('?daftar__cols=all'));
      assert.equal(heads(p.body).length, 7);
      assert.doesNotMatch(p.body, /Kolom: /);
   });

   test('reports survive a new import; a column removed since is left out; a removed report region takes its reports', async () => {
      const b = await user();
      await b.open(url('?daftar__cols=1&daftar__col=NAMA&daftar__col=STATUS'));
      await b.open(url('?daftar__fc=STATUS&daftar__fo=eq&daftar__fv=Aktif'));
      await act(b, { action: 'save', name: 'Status', kind: 'private' });
      const id = await idOf('Status');
      const spec = readFileSync(join(import.meta.dirname, '../examples/emp/app.yaml'), 'utf8').replace(/parsing_schema: \w+/, `parsing_schema: ${env.schema}`);
      await importApp(env.pool, env.ws, spec.replace('          - { name: STATUS, label: Status }\n', ''), 'test');
      assert.ok(await idOf('Status'), 'kept by the import');
      const fresh = new Browser(env);
      await fresh.login();
      const p = await fresh.open(url(`?daftar__rpt=${id}`));
      assert.deepEqual(heads(p.body), ['Nama'], 'STATUS is no longer a column');

      await importApp(env.pool, env.ws, spec.replace('static_id: daftar', 'static_id: daftar_baru'), 'test');
      const left = (await env.pool.query("select count(*)::int as n from rpx.saved_reports where region_sid = 'daftar'")).rows[0].n;
      assert.equal(left, 0);
      await importApp(env.pool, env.ws, spec, 'test');
   });

   test('the panel posts with the session token; a stale token or no session is refused', async () => {
      const b = await user();
      const bad = await b.post(action(), { __csrf: 'salah', action: 'save', name: 'X', kind: 'private' });
      assert.equal(bad.statusCode, 403);
      const anon = new Browser(env);
      const r = await anon.post(action(), { __csrf: 'x', action: 'save', name: 'X', kind: 'private' });
      assert.equal(r.statusCode, 303);
      assert.match(String(r.headers.location), /\/login/);
      assert.equal((await b.post(`${env.base}/1/region/tidak-ada/report`, { __csrf: 'x' })).statusCode, 404);
      assert.equal(await idOf('X'), undefined);
   });
});
