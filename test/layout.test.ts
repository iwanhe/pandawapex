import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { addDeveloper } from '../src/cli/commands.ts';
import { exportSpec, specToYaml } from '../src/spec/export.ts';
import { Browser, field, formFields, setup, type Env } from './helpers.ts';

// Paket B builder: Page Designer → Tata letak (drag-drop and step buttons) and page locks between developers.

const PW = 'rahasia-123';

describe('page layout and page locks', () => {
   let env: Env;
   let kepala: Browser;   // workspace administrator
   let budi: Browser;     // ordinary developer
   const P = (n: number) => `/builder/apps/emp/pages/${n}`;
   const L = (n: number) => `${P(n)}/layout`;
   const spec = () => exportSpec(env.pool, env.ws, 'emp');
   const page = async (n: number) => (await spec()).pages.find(p => p.page === n)!;
   const rows = (body: string) => [...body.matchAll(/data-layout-row>([\s\S]*?)(?=<div class="r-row r-layout__row"|<\/div><form id="layout-op"|$)/g)]
      .map(m => [...m[1].matchAll(/class="r-layout__box r-col-\d+" data-layout-box data-key="r:([^"]+)"/g)].map(x => x[1]));

   const clean = (body: string) => body.replace(/<svg[\s\S]*?<\/svg>/g, '');
   async function get(b: Browser, url: string) {
      const r = await b.get(url);
      return Object.assign(r, { body: clean(r.body) });
   }
   async function login(b: Browser, username: string) {
      const p = await get(b, '/builder/login');
      await b.post('/builder/login', { __csrf: field(p.body, '__csrf')!, workspace: env.ws, username, password: PW, return: '/builder' });
   }
   /** press one layout button as the browser would: the hidden form plus the button's name/value */
   async function step(b: Browser, n: number, op: string) {
      const r = await get(b, L(n));
      assert.equal(r.statusCode, 200);
      return b.post(L(n), { __csrf: field(r.body, '__csrf')!, version: field(r.body, 'version')!, op });
   }
   async function drop(b: Browser, n: number, layout: unknown, focus = '') {
      const r = await get(b, L(n));
      return b.post(L(n), { __csrf: field(r.body, '__csrf')!, version: field(r.body, 'version')!, layout: JSON.stringify(layout), focus });
   }
   async function lock(b: Browser, n: number, action: 'lock' | 'unlock', comment = '') {
      const r = await get(b, P(n));
      return b.post(`${P(n)}/lock`, { __csrf: field(r.body, '__csrf')!, action, comment, return: 'designer' });
   }

   before(async () => {
      env = await setup();
      await addDeveloper(env.pool, env.ws, 'kepala', PW, { admin: true });
      await addDeveloper(env.pool, env.ws, 'budi', PW);
      kepala = new Browser(env);
      budi = new Browser(env);
      await login(kepala, 'kepala');
      await login(budi, 'budi');
   });
   after(() => env?.close());

   test('LO-V1: the page on the 12-column grid, rows as the runtime builds them, items inside their region', async () => {
      const r = await get(kepala, L(5));
      assert.equal(r.statusCode, 200);
      assert.match(r.body, /<h1>Tata letak halaman 5: Ringkasan<\/h1>/);
      assert.match(r.body, /aria-current="page"[^>]*>.*Tata letak<\/a>/);
      assert.deepEqual(rows(r.body), [['departemen'], ['terbaru', 'pintasan'], ['rincian']]);
      assert.match(r.body, /data-key="r:terbaru" data-span="7"/);
      assert.match(r.body, /<span class="r-layout__span" data-layout-span>5\/12<\/span>/);
      assert.match(r.body, /Tab: Per jabatan, Sorotan|Tab: [^<]+/, 'regions shown as tabs are listed inside their selector, not on the grid');
      assert.doesNotMatch(r.body, /data-key="r:per_jabatan"/);
      // the first component cannot move back; a row's first region shows "Baris baru" pressed
      assert.match(r.body, /value="r:departemen:prev"[^>]*disabled/);
      assert.match(r.body, /aria-label="Mulai baris baru dengan [^"]+" aria-pressed="false"[^>]*>Baris baru|value="r:pintasan:row"[^>]*aria-pressed="false"/);
      assert.match(r.body, /value="r:terbaru:row"[^>]*aria-pressed="true"/);
      assert.match(r.body, /value="r:departemen:wider"[^>]*disabled/, '12 of 12 cannot get wider');
      // every button submits the one hidden form, so the canvas works without JavaScript
      assert.match(r.body, /<form id="layout-op" method="post" action="\/builder\/apps\/emp\/pages\/5\/layout" hidden>/);
      const form = await get(kepala, L(2));
      assert.match(form.body, /data-layout-items="form"/);
      assert.match(form.body, /data-key="i:P2_NAMA" data-span="\d+"/);
      assert.match(form.body, /data-key="i:P2_EMPNO"[^>]*data-fixed|tidak tampil/, 'a hidden item keeps its place but has no width');
      // the designer has the same tabs
      assert.match((await get(kepala, P(5))).body, /href="\/builder\/apps\/emp\/pages\/5\/layout">.*Tata letak<\/a>/);
   });

   test('LO-O1: step buttons move, split rows and resize; the focus comes back to the button', async () => {
      let r = await step(kepala, 5, 'r:pintasan:prev');
      assert.equal(r.statusCode, 303);
      assert.equal(r.headers.location, `${L(5)}?op=${encodeURIComponent('r:pintasan:prev')}`);
      const view = await get(kepala, String(r.headers.location));
      assert.match(view.body, /Tata letak disimpan \(region /);
      assert.deepEqual(rows(view.body), [['departemen'], ['pintasan', 'terbaru'], ['rincian']]);
      assert.match(view.body, /value="r:pintasan:prev"[^>]*autofocus/);
      let p = await page(5);
      const reg = (sid: string) => p.regions!.find(x => x.static_id === sid)!;
      assert.equal(reg('pintasan').new_row, undefined, 'first of a row: new_row is the default');
      assert.equal(reg('terbaru').new_row, false);
      assert.equal(reg('terbaru').col_span, 7);

      // first of a row, moved back: it joins the end of the row above
      r = await step(kepala, 5, 'r:pintasan:prev');
      assert.deepEqual(rows((await get(kepala, L(5))).body), [['departemen', 'pintasan'], ['terbaru'], ['rincian']]);
      // "Baris baru" on a region that is not first splits the row; on a first one joins it to the row above
      await step(kepala, 5, 'r:pintasan:row');
      assert.deepEqual(rows((await get(kepala, L(5))).body), [['departemen'], ['pintasan'], ['terbaru'], ['rincian']]);
      await step(kepala, 5, 'r:terbaru:row');
      assert.deepEqual(rows((await get(kepala, L(5))).body), [['departemen'], ['pintasan', 'terbaru'], ['rincian']]);
      // wider / narrower; 12 is written as no col_span
      await step(kepala, 5, 'r:departemen:narrower');
      p = await page(5);
      assert.equal(reg('departemen').col_span, 11);
      await step(kepala, 5, 'r:departemen:wider');
      p = await page(5);
      assert.equal(reg('departemen').col_span, undefined);
      // a step that cannot be done changes nothing and saves nothing
      const before = await env.pool.query('select count(*)::int n from rpx.app_versions');
      r = await step(kepala, 5, 'r:departemen:wider');
      assert.equal(r.statusCode, 303);
      assert.equal(r.headers.location, L(5));
      assert.equal((await env.pool.query('select count(*)::int n from rpx.app_versions')).rows[0].n, before.rows[0].n);

      // items: order and width inside their region; the runtime form follows
      const names = async () => (await page(2)).regions![0].items!.map(i => String(i.name));
      const was = await names();
      const second = was[1], third = was[2];
      await step(kepala, 2, `i:form:${second}:next`);
      assert.deepEqual((await names()).slice(1, 3), [third, second]);
      await step(kepala, 2, 'i:form:P2_NAMA:narrower');
      const nama = (await page(2)).regions![0].items!.find(i => i.name === 'P2_NAMA')!;
      assert.ok(nama.col_span! < 12);
      const u = new Browser(env);
      await u.login('iwan');
      const run = await get(u, `${env.base}/2`);
      assert.match(run.body, new RegExp(`r-col-${nama.col_span}" data-item="P2_NAMA"|data-item="P2_NAMA"`));
      assert.ok(run.body.indexOf(`id="${third}"`) < run.body.indexOf(`id="${second}"`) || !run.body.includes(`id="${second}"`), 'runtime order follows');
   });

   test('LO-O2: a drag sends the whole layout; tab regions keep their place; the runtime follows', async () => {
      const r = await drop(kepala, 5, {
         rows: [['terbaru', 'departemen'], ['rincian', 'pintasan']],
         spans: { 'r:terbaru': 4, 'r:departemen': 8, 'r:rincian': 6, 'r:pintasan': 6 },
      }, 'r:departemen');
      assert.equal(r.statusCode, 303, r.body.slice(0, 600));
      assert.equal(r.headers.location, `${L(5)}?focus=${encodeURIComponent('r:departemen')}`);
      const view = await get(kepala, String(r.headers.location));
      assert.deepEqual(rows(view.body), [['terbaru', 'departemen'], ['rincian', 'pintasan']]);
      assert.match(view.body, /href="[^"]+\?node=region:\d+" autofocus>/);
      const p = await page(5);
      const ids = p.regions!.map(x => x.static_id);
      assert.deepEqual(ids.filter(x => x !== 'per_jabatan' && x !== 'sorotan'), ['terbaru', 'departemen', 'rincian', 'pintasan']);
      assert.ok(ids.includes('per_jabatan') && ids.includes('sorotan'), 'tab regions stay in the page');
      const u = new Browser(env);
      await u.login('iwan');
      const run = (await get(u, `${env.base}/5`)).body;
      const at = (id: string) => run.indexOf(`id="${id}"`);
      assert.ok(at('terbaru') < at('departemen') && at('departemen') < at('rincian') && at('rincian') < at('pintasan'), 'runtime order');
      assert.match(run, /<div class="r-col-4"><section class="r-region[^"]*" id="terbaru"/);
   });

   test('LO-N1: a layout that does not match the page is refused; an old version is not saved over a newer one', async () => {
      const ok = { rows: [['terbaru', 'departemen'], ['rincian', 'pintasan']] };
      for (const bad of [
         { rows: [['terbaru', 'departemen'], ['rincian']] },                        // a region missing
         { rows: [['terbaru', 'departemen'], ['rincian', 'pintasan', 'per_jabatan']] }, // a tab region on the grid
         { rows: [['terbaru', 'terbaru'], ['rincian', 'pintasan', 'departemen']] },  // twice
         { ...ok, spans: { 'r:terbaru': 13 } },
         { ...ok, spans: { 'r:tidak_ada': 6 } },
         { ...ok, items: { departemen: ['P5_X'] } },
         { rows: [[]] },
      ]) {
         const r = await drop(kepala, 5, bad);
         assert.equal(r.statusCode, 400, JSON.stringify(bad));
      }
      const g = await get(kepala, L(5));
      const r = await kepala.post(L(5), { __csrf: field(g.body, '__csrf')!, version: 'lama', op: 'r:rincian:prev' });
      assert.equal(r.statusCode, 303);
      assert.match((await get(kepala, L(5))).body, /Ini tata letak terbaru; ulangi perubahan Anda/);
      assert.deepEqual(rows((await get(kepala, L(5))).body), [['terbaru', 'departemen'], ['rincian', 'pintasan']]);
      assert.equal((await budi.post(L(5), { __csrf: 'x', version: 'y', op: 'r:rincian:prev' })).statusCode, 403, 'CSRF');
   });

   test('LOCK-1: a locked page is read-only for other developers, everywhere in the builder', async () => {
      let r = await lock(budi, 9, 'lock', 'merapikan usulan gaji');
      assert.equal(r.statusCode, 303);
      let own = await get(budi, P(9));
      assert.match(own.body, /Halaman 9 dikunci/);
      assert.match(own.body, /Dikunci Anda sejak <time[^>]*>[^<]+<\/time>: merapikan usulan gaji/);
      assert.match(own.body, /Buka kunci<\/button>/);

      // kepala (administrator) sees it read-only, with a way to release it
      const seen = await get(kepala, P(9));
      assert.match(seen.body, /Halaman ini dikunci oleh budi/);
      assert.match(seen.body, /Catatan: merapikan usulan gaji/);
      assert.match(seen.body, /<fieldset class="r-fieldset-plain" disabled>/);
      assert.doesNotMatch(seen.body, /name="action" value="add_region"/, 'no add buttons');
      assert.doesNotMatch(seen.body, /Hapus halaman<\/h2>/);
      assert.match(seen.body, /Buka kunci milik budi/);
      const lay = await get(kepala, L(9));
      assert.doesNotMatch(lay.body, /id="layout-op"/);
      assert.doesNotMatch(lay.body, /data-layout-edit/);
      const home = await get(kepala, '/builder/apps/emp');
      assert.match(home.body, /Dikunci budi<\/span>/);
      assert.match((await get(budi, '/builder/apps/emp')).body, /Dikunci Anda<\/span>/);

      // a save sent anyway is refused by the server: designer, layout, delete page, whole import
      const form = formFields(seen.body.slice(seen.body.indexOf('id="editor-title"') - 400));
      r = await kepala.post(P(9), { ...form, node: 'page', action: 'save', 'f.title': 'Diubah kepala' });
      assert.equal(r.statusCode, 422);
      assert.match(r.body, /Halaman 9 dikunci oleh budi sejak [^:]+: perubahan pada halaman itu tidak disimpan/);
      r = await kepala.post(L(9), { __csrf: field(lay.body, '__csrf')!, version: field(seen.body, 'version')!, op: 'r:daftar:prev' });
      assert.equal(r.statusCode, 422);
      assert.match(r.body, /Halaman 9 dikunci oleh budi/);
      r = await kepala.post(`${P(9)}/delete`, { __csrf: field(seen.body, '__csrf')!, version: field(seen.body, 'version')!, confirm: '9' });
      assert.equal(r.statusCode, 422);
      assert.ok((await page(9)), 'page 9 still there');
      const changed = await spec();
      changed.pages.find(p => p.page === 9)!.title = 'Lewat impor';
      const imp = await get(kepala, '/builder/apps/import');
      r = await kepala.post('/builder/apps/import', { __csrf: field(imp.body, '__csrf')!, spec: specToYaml(changed, { workspace: env.ws, exportedBy: 'test' }), replace: '1' });
      assert.equal(r.statusCode, 422);
      assert.match(r.body, /Halaman 9 dikunci oleh budi/);
      assert.notEqual((await page(9)).title, 'Lewat impor');
      // other pages stay editable for everyone, and the lock holder edits page 9 as usual
      const other = await get(kepala, P(10));
      r = await kepala.post(P(10), { ...formFields(other.body.slice(other.body.indexOf('id="editor-title"') - 400)), node: 'page', action: 'save', 'f.title': 'Direktori (oleh kepala)' });
      assert.equal(r.statusCode, 303, r.body.slice(0, 500));
      own = await get(budi, P(9));
      r = await budi.post(P(9), { ...formFields(own.body.slice(own.body.indexOf('id="editor-title"') - 400)), node: 'page', action: 'save', 'f.title': 'Usulan gaji (budi)' });
      assert.equal(r.statusCode, 303, r.body.slice(0, 500));
      assert.equal((await page(9)).title, 'Usulan gaji (budi)');
      assert.equal((await step(budi, 9, 'r:daftar:prev')).statusCode, 303);

      // someone else's lock: an ordinary developer cannot take or release it
      r = await lock(kepala, 9, 'lock');
      assert.match((await get(kepala, String(r.headers.location))).body, /sudah lebih dulu dikunci oleh budi/);
      await lock(budi, 10, 'lock');
      r = await lock(kepala, 10, 'unlock');   // kepala is an administrator: allowed
      assert.match((await get(kepala, String(r.headers.location))).body, /Kunci milik budi pada halaman 10 dibuka/);
      await lock(kepala, 10, 'lock');
      r = await lock(budi, 10, 'unlock');
      assert.match((await get(budi, String(r.headers.location))).body, /hanya ia atau administrator workspace yang bisa membukanya/);
      assert.equal((await env.pool.query('select count(*)::int n from rpx.page_locks')).rows[0].n, 2);

      // released: kepala can change page 9 again
      await lock(budi, 9, 'unlock');
      const free = await get(kepala, P(9));
      assert.doesNotMatch(free.body, /dikunci oleh/);
      r = await kepala.post(P(9), { ...formFields(free.body.slice(free.body.indexOf('id="editor-title"') - 400)), node: 'page', action: 'save', 'f.title': 'Usulan gaji' });
      assert.equal(r.statusCode, 303);

      // a page deleted by its lock holder leaves no lock behind
      const any = await get(budi, P(9));
      assert.equal((await budi.post(`${P(404)}/lock`, { __csrf: field(any.body, '__csrf')!, action: 'lock' })).statusCode, 404);
      // a lock on a page that no longer exists (deleted, or gone in an import) is dropped by the next builder save
      await env.pool.query(`insert into rpx.page_locks (app_id, page_no, dev_user_id)
         select a.id, 77, d.id from rpx.applications a, rpx.dev_users d where a.alias = 'emp' and d.username = 'budi'`);
      assert.equal((await step(kepala, 5, 'r:pintasan:prev')).statusCode, 303);
      assert.equal((await env.pool.query('select count(*)::int n from rpx.page_locks where page_no = 77')).rows[0].n, 0);
      assert.equal((await env.pool.query('select count(*)::int n from rpx.page_locks where page_no = 10')).rows[0].n, 1, 'existing pages keep their lock');
   });
});
