import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { addDeveloper } from '../src/cli/commands.ts';
import { Browser, field, formFields, links, setup, type Env } from './helpers.ts';

// Setelah checkpoint 4: developer toolbar (padanan APEX Developer Toolbar) and debug messages (View Debug).
// The toolbar appears on runtime pages only for a developer of the app's workspace signed in to the builder in the
// same browser; Debug records each request of that app session, without item values.

const PW = 'rahasia-123';

async function devLogin(b: Browser, ws: string) {
   const page = await b.get('/builder/login');
   await b.post('/builder/login', { __csrf: field(page.body, '__csrf') ?? '', workspace: ws, username: 'admin', password: PW, return: '/builder' });
   return b.get('/builder');      // any builder page hands the session to the runtime pages
}

describe('developer toolbar and debug', () => {
   let env: Env;
   before(async () => {
      env = await setup();
      await addDeveloper(env.pool, env.ws, 'admin', PW);
   });
   after(async () => { await env?.close(); });

   const views = async () => (await env.pool.query(
      `select v.id, v.page_no, v.kind, v.request, v.status, v.username from rpx.debug_views v
         join rpx.applications a on a.id = v.app_id join rpx.workspaces w on w.id = a.workspace_id
        where w.name = $1 order by v.started_at`, [env.ws])).rows;
   const messages = async (id: string) => (await env.pool.query(
      'select component, message from rpx.debug_messages where page_view_id = $1 order by id', [id])).rows as { component: string; message: string }[];

   test('an application user alone sees no toolbar, and the developer addresses do not exist for him', async () => {
      const b = new Browser(env);
      await b.login();
      const p = await b.open(`${env.base}/1`);
      assert.doesNotMatch(p.body, /r-devbar/);
      assert.equal((await b.get(`${env.base}/1/dev/session`)).statusCode, 404);
      assert.equal((await b.post(`${env.base}/1/dev/debug`, { __csrf: field(p.body, '__csrf')! })).statusCode, 404);
   });

   test('a builder page hands the developer session to the runtime pages of its workspace only', async () => {
      const b = new Browser(env);
      const r = await devLogin(b, env.ws);
      const set = [r.headers['set-cookie']].flat().join('\n');
      assert.match(set, new RegExp(`rpx_dev_rt=[0-9a-f-]{36}; Path=/r/${env.ws}; HttpOnly; SameSite=Lax`));
   });

   test('a signed-in developer sees the toolbar: builder, designer of this page, session, debug, debug log', async () => {
      const b = new Browser(env);
      await devLogin(b, env.ws);
      await b.login();
      const p = await b.open(`${env.base}/1`);
      assert.match(p.body, /<aside class="r-devbar" aria-label="Toolbar developer">/);
      assert.match(p.body, /href="\/builder\/apps\/emp"[^>]*>[\s\S]*?Aplikasi<\/a>/);
      assert.match(p.body, /href="\/builder\/apps\/emp\/pages\/1"[^>]*>[\s\S]*?Ubah halaman 1<\/a>/);
      assert.match(p.body, new RegExp(`href="${env.base}/1/dev/session"`));
      assert.match(p.body, /aria-pressed="false">[\s\S]*?Debug: mati<\/button>/);
      assert.match(p.body, /href="\/builder\/apps\/emp\/debug\?page=1"/);
      // not inside a dialog page
      const list = await b.open(`${env.base}/1`);
      const form = await b.open(links(list.body).find(l => l.includes('P2_EMPNO='))!.replace(/(\?|$)/, '?dialog=1&'));
      assert.doesNotMatch(form.body, /r-devbar/);
   });

   test('a developer of another workspace gets no toolbar here', async () => {
      const other = await setup();
      try {
         await addDeveloper(other.pool, other.ws, 'admin', PW);
         const o = new Browser(other);
         await devLogin(o, other.ws);
         const b = new Browser(env);
         await b.login();
         b.cookies.set('rpx_dev_rt', o.cookies.get('rpx_dev_rt')!);
         const p = await b.open(`${env.base}/1`);
         assert.doesNotMatch(p.body, /r-devbar/);
         assert.equal((await b.get(`${env.base}/1/dev/session`)).statusCode, 404);
      } finally {
         await other.close();
      }
   });

   test('Session shows the session state by page, without internal values', async () => {
      const b = new Browser(env);
      await devLogin(b, env.ws);
      await b.login();
      const list = await b.open(`${env.base}/1`);
      await b.open(links(list.body).find(l => l.includes('P2_EMPNO='))!);
      const s = await b.get(`${env.base}/2/dev/session`);
      assert.equal(s.statusCode, 200);
      assert.match(s.body, /<h1>Session state<\/h1>/);
      assert.match(s.body, /<h2 class="r-region__title">Item halaman 2<\/h2>[\s\S]*<code>P2_NAMA<\/code>/);
      assert.match(s.body, /pengguna <strong>iwan<\/strong>/);
      assert.doesNotMatch(s.body, /<code>__/);
      assert.match(s.body, /\d+ nilai internal/);
      assert.match(s.body, new RegExp(`href="${env.base}/2"`));
   });

   test('Debug on records page views, submits, dynamic actions and grid saves with steps and SQL, never item values', async () => {
      const b = new Browser(env);
      await devLogin(b, env.ws);
      await b.login();
      const p1 = await b.open(`${env.base}/1`);
      const before_ = (await views()).length;
      // switch on
      const on = await b.post(`${env.base}/1/dev/debug`, { __csrf: field(p1.body, '__csrf')! });
      assert.equal(on.statusCode, 303);
      const shown = await b.open(`${env.base}/1`);
      assert.match(shown.body, /aria-pressed="true">[\s\S]*?Debug: nyala<\/button>/);
      let v = (await views()).slice(before_);
      assert.equal(v.length, 1);
      assert.deepEqual([v[0].page_no, v[0].kind, v[0].status, v[0].username], [1, 'show', 200, 'iwan']);
      const m = await messages(v[0].id);
      assert.ok(m.some(x => x.component === 'page' && /Halaman 1 .* dibuka/.test(x.message)));
      assert.ok(m.some(x => x.component.startsWith('region ') && /ditampilkan \(\d+\.\d ms\)/.test(x.message)));
      assert.ok(m.some(x => x.component === 'sql' && /select/i.test(x.message)));

      // a submit that fails a check: kind accept, 422, the validation message, no typed value
      const list = await b.open(`${env.base}/1`);
      const form = await b.open(links(list.body).find(l => l.includes('P2_EMPNO='))!);
      const typed = 'Nilai-Rahasia-' + Date.now();
      const bad = await b.post(`${env.base}/2`, { ...formFields(form.body), P2_NAMA: '', P2_JABATAN: typed, REQUEST: 'SIMPAN' });
      assert.equal(bad.statusCode, 422);
      v = (await views()).slice(before_);
      const acc = v.find(x => x.kind === 'accept')!;
      assert.deepEqual([acc.page_no, acc.request, acc.status], [2, 'SIMPAN', 422]);
      const am = await messages(acc.id);
      assert.ok(am.some(x => /^validation P2_NAMA$/.test(x.component) && /gagal: /.test(x.message)));
      assert.ok(am.some(x => x.component === 'submit' && /P2_JABATAN/.test(x.message)));
      const all = (await env.pool.query('select message from rpx.debug_messages m join rpx.debug_views v on v.id = m.page_view_id where v.session_id = (select session_id from rpx.debug_views where id = $1)', [acc.id])).rows;
      assert.ok(!all.some(x => x.message.includes(typed)), 'item values are never in the log');

      // a grid save: kind grid, its statements, its status
      const g = await b.open(`${env.base}/6`);
      const gr = await env.app.inject({ method: 'POST', url: `${env.base}/6/region/grid_karyawan/grid`,
         payload: { __csrf: field(g.body, '__csrf'), changes: [{ id: 'n1', op: 'insert', values: { NAMA: 'Debug Grid', TGL_MASUK: '2026-12-01', GAJI: '100' } }] },
         headers: { cookie: [...b.cookies].map(([k, x]) => `${k}=${x}`).join('; '), 'content-type': 'application/json' } });
      assert.equal(gr.statusCode, 200, gr.body);
      const gv = (await views()).filter(x => x.kind === 'grid').at(-1)!;
      assert.deepEqual([gv.page_no, gv.request, gv.status], [6, 'grid_karyawan', 200]);
      assert.ok((await messages(gv.id)).some(x => x.component === 'sql' && /^insert into/i.test(x.message)));

      // switch off: nothing more is recorded
      const again = await b.open(`${env.base}/1`);
      await b.post(`${env.base}/1/dev/debug`, { __csrf: field(again.body, '__csrf')! });
      const n = (await views()).length;
      await b.open(`${env.base}/1`);
      assert.equal((await views()).length, n);
   });

   test('the builder lists the requests of the app, filters by page, shows one, and clears them', async () => {
      const b = new Browser(env);
      await devLogin(b, env.ws);
      const home = await b.get('/builder/apps/emp');
      assert.match(home.body, /href="\/builder\/apps\/emp\/debug"[^>]*>[\s\S]*?Log debug<\/a>/);
      const list = await b.get('/builder/apps/emp/debug');
      assert.equal(list.statusCode, 200);
      assert.match(list.body, /<h1>Log debug<\/h1>/);
      assert.match(list.body, /<td>Kirim<\/td>/);
      const only2 = await b.get('/builder/apps/emp/debug?page=2');
      assert.match(only2.body, /<h2 class="r-region__title" id="dbg-title">Halaman 2 \(/);
      const pages = [...only2.body.matchAll(/<\/a><\/td>\s*<td class="r-num">(\d+)<\/td>/g)].map(x => x[1]);
      assert.ok(pages.length > 0 && pages.every(x => x === "2"), pages.join());
      const id = /href="\/builder\/apps\/emp\/debug\/([0-9a-f-]{36})"/.exec(only2.body)![1];
      const one = await b.get(`/builder/apps/emp/debug/${id}`);
      assert.equal(one.statusCode, 200);
      assert.match(one.body, /<h1>Debug halaman 2<\/h1>/);
      assert.match(one.body, /validation P2_NAMA/);
      assert.equal((await b.get('/builder/apps/emp/debug/00000000-0000-0000-0000-000000000000')).statusCode, 404);
      const cleared = await b.post('/builder/apps/emp/debug/clear', { __csrf: field(list.body, '__csrf')! });
      assert.equal(cleared.statusCode, 303);
      assert.equal((await views()).length, 0);
      assert.match((await b.get('/builder/apps/emp/debug')).body, /Belum ada log debug/);
   });

   test('signing out of the builder takes the toolbar away', async () => {
      const b = new Browser(env);
      const home = await devLogin(b, env.ws);
      const out = await b.post('/builder/logout', { __csrf: field(home.body, '__csrf')! });
      assert.match([out.headers['set-cookie']].flat().join('\n'), new RegExp(`rpx_dev_rt=; Max-Age=0; Path=/r/${env.ws}`));
      await b.login();
      assert.doesNotMatch((await b.open(`${env.base}/1`)).body, /r-devbar/);
   });
});
