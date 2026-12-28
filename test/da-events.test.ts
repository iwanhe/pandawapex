import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { addDeveloper } from '../src/cli/commands.ts';
import { exportSpec, specToYaml } from '../src/spec/export.ts';
import { jsFunctions, parseSpec, SpecError } from '../src/spec/import.ts';
import { applyRowOp, draftFromBody, draftFromDa, draftToDa } from '../src/builder/da-editor.ts';
import { Browser, field, formFields, setup, type Env } from './helpers.ts';

// Dynamic action events get_focus, lose_focus, after_refresh, dialog_closed, custom; the actions trigger_event and
// execute_javascript; the application's JavaScript file (spec, app.js, builder page). The browser side is covered by
// e2e/da-events.spec.ts.

const E2E_APP = readFileSync(new URL('../e2e/da2-app.yaml', import.meta.url), 'utf8');
const problems = (text: string) => {
   try { parseSpec(text); } catch (e) { if (e instanceof SpecError) return e.problems.join('\n'); throw e; }
   return '';
};

describe('DA events and JavaScript: spec checks', () => {
   test('the e2e app is valid; jsFunctions finds what rpx.define registers', () => {
      assert.equal(problems(E2E_APP), '');
      assert.deepEqual(jsFunctions(`rpx.define('a', f); rpx . define ( "b_2", g ); // rpx.define(x)\nrpx.define('a', h)`), ['a', 'b_2']);
      assert.deepEqual(jsFunctions(undefined), []);
   });

   const das = (list: string, js = "  rpx.define('rapikan_kode', () => {});\n") => E2E_APP
      .replace(/^javascript: \|\n[\s\S]*?\npages:/m, `javascript: |\n${js}pages:`)
      .replace(/    dynamic_actions:\n[\s\S]*?\n  - page: 2/, `    dynamic_actions:\n${list}\n  - page: 2`);
   const cases: [string, string, RegExp][] = [
      ['get_focus without items', '      - { name: a, event: get_focus, actions: [ { action: hide, items: [P1_FOKUS] } ] }', /event get_focus needs items/],
      ['items on after_refresh', '      - { name: a, event: after_refresh, regions: [jumlah], items: [P1_KODE], actions: [ { action: hide, items: [P1_FOKUS] } ] }', /items only apply to events change, key_release, get_focus, lose_focus/],
      ['after_refresh without regions', '      - { name: a, event: after_refresh, actions: [ { action: hide, items: [P1_FOKUS] } ] }', /event after_refresh needs regions/],
      ['after_refresh of an unknown region', '      - { name: a, event: after_refresh, regions: [lain], actions: [ { action: hide, items: [P1_FOKUS] } ] }', /region lain is not a region on page 1/],
      ['after_refresh that refreshes itself', '      - { name: a, event: after_refresh, regions: [jumlah], actions: [ { action: refresh, regions: [jumlah] } ] }', /refreshes region jumlah, which runs it again/],
      ['regions on change', '      - { name: a, event: change, items: [P1_KODE], regions: [jumlah], actions: [ { action: hide, items: [P1_FOKUS] } ] }', /regions only apply to event after_refresh/],
      ['custom without a name', '      - { name: a, event: custom, actions: [ { action: hide, items: [P1_FOKUS] } ] }', /event custom needs custom_event/],
      ['custom that raises itself', '      - { name: a, event: custom, custom_event: x, actions: [ { action: trigger_event, custom_event: x } ] }', /triggers x, which runs it again/],
      ['custom_event on page_load', '      - { name: a, event: page_load, custom_event: x, actions: [ { action: hide, items: [P1_FOKUS] } ] }', /custom_event only applies to event custom/],
      ['trigger_event without a name', '      - { name: a, event: page_load, actions: [ { action: trigger_event } ] }', /trigger_event: needs custom_event/],
      ['custom_event on hide', '      - { name: a, event: page_load, actions: [ { action: hide, items: [P1_FOKUS], custom_event: x } ] }', /custom_event only applies to trigger_event/],
      ['execute_javascript without function', '      - { name: a, event: page_load, actions: [ { action: execute_javascript } ] }', /execute_javascript: needs function/],
      ['a function the file does not define', '      - { name: a, event: page_load, actions: [ { action: execute_javascript, function: tidak_ada } ] }', /function tidak_ada is not registered in the application's javascript/],
      ['function on alert', '      - { name: a, event: page_load, actions: [ { action: alert, message: x, function: rapikan_kode } ] }', /function only applies to execute_javascript/],
   ];
   for (const [name, list, expected] of cases) test(`rejects: ${name}`, () => assert.match(problems(das(list)), expected));

   test('a syntax error in the file is reported with its line; the file is never run', () => {
      globalThis.__rpxRan = false;
      const p = problems(das('      - { name: a, event: page_load, actions: [ { action: hide, items: [P1_FOKUS] } ] }',
         "  globalThis.__rpxRan = true;\n  rpx.define('x', () => {\n    if (\n  });\n"));
      assert.match(p, /javascript line \d+: /);
      assert.equal(globalThis.__rpxRan, false);
      assert.equal(problems(das('      - { name: a, event: page_load, actions: [ { action: hide, items: [P1_FOKUS] } ] }',
         '  globalThis.__rpxRan = true;\n')), '');
      assert.equal(globalThis.__rpxRan, false, 'compiled, not run');
   });

   test('the schema rejects bad names and a file over 256 KB', () => {
      assert.throws(() => parseSpec(das('      - { name: a, event: custom, custom_event: "Bad Name", actions: [ { action: hide, items: [P1_FOKUS] } ] }')), SpecError);
      assert.throws(() => parseSpec(das('      - { name: a, event: page_load, actions: [ { action: execute_javascript, function: "a-b" } ] }')), SpecError);
      assert.throws(() => parseSpec(das('      - { name: a, event: page_load, actions: [ { action: hide, items: [P1_FOKUS] } ] }', `  // ${'x'.repeat(262200)}\n`)), SpecError);
   });

   test('the DA editor keeps the new fields and drops the ones that do not apply', () => {
      const spec = parseSpec(E2E_APP);
      for (const da of spec.pages[0].dynamic_actions!) {
         const { da: back, errors } = draftToDa(draftFromDa(da));
         assert.deepEqual(errors, {}, da.name);
         assert.deepEqual(back, JSON.parse(JSON.stringify({ ...da, actions: da.actions, else: da.else })), da.name);
      }
      const d = draftFromBody({
         'da.name': 'x', 'da.event': 'custom', 'da.custom_event': 'Salah Nama', 'da.items': 'P1_KODE', 'da.regions': 'jumlah',
         'a.count': '1', 'a.0.action': 'execute_javascript', 'a.0.function': 'f', 'a.0.custom_event': 'buang', 'a.0.message': 'buang',
      });
      const r = draftToDa(d);
      assert.match(r.errors['da.custom_event'], /huruf kecil/);
      assert.deepEqual(r.da.actions, [{ action: 'execute_javascript', function: 'f' }]);
      assert.equal(r.da.items, undefined);
      assert.equal(r.da.regions, undefined);
      assert.ok(applyRowOp(d, 'add'));
   });
});

describe('DA events and JavaScript: runtime and builder', () => {
   let env: Env;
   let dev: Browser;
   before(async () => {
      env = await setup();
      await addDeveloper(env.pool, env.ws, 'admin', 'rahasia-123').catch(() => {});
      dev = new Browser(env);
      const p = await dev.get('/builder/login');
      await dev.post('/builder/login', { __csrf: field(p.body, '__csrf')!, workspace: env.ws, username: 'admin', password: 'rahasia-123', return: '/builder' });
   });
   after(async () => { await env?.close(); });

   test('emp: app.js after rpx.js on every page (login too), versioned, immutable, CSP unchanged', async () => {
      const anon = new Browser(env);
      const login = await anon.open(`${env.base}/login`);
      const src = /<script src="([^"]*\/app\.js\?v=[0-9a-f]{10})" defer><\/script>/.exec(login.body)?.[1];
      assert.ok(src, 'the login page loads it');
      assert.ok(login.body.indexOf('/static/rpx.js') < login.body.indexOf(src!), 'after rpx.js');
      const js = await anon.get(src!);
      assert.equal(js.statusCode, 200);
      assert.match(String(js.headers['content-type']), /^text\/javascript/);
      assert.match(String(js.headers['cache-control']), /immutable/);
      assert.match(js.body, /rpx\.define\('rapikan_nama'/);
      assert.match(String((await anon.get(`${env.base}/app.js?v=lama`)).headers['cache-control']), /max-age=300/);
      assert.match(String(login.headers['content-security-policy']), /script-src 'self';/);

      const b = new Browser(env);
      await b.login();
      const p2 = await b.open(`${env.base}/2`);
      const das = JSON.parse(/<script type="application\/json" id="rpx-da">([^<]*)<\/script>/.exec(p2.body)![1]);
      assert.deepEqual(das.find((d: { name: string }) => d.name === 'rapikan_nama'),
         { name: 'rapikan_nama', event: 'lose_focus', items: ['P2_NAMA'], when: null,
            actions: [{ action: 'execute_javascript', items: ['P2_NAMA'], function: 'rapikan_nama' }], else: [] });
      const p6 = await b.open(`${env.base}/6`);
      assert.match(p6.body, /"event":"after_refresh","regions":\["grid_karyawan"\]/);
   });

   test('an application without JavaScript loads no file and answers 404 for it', async () => {
      await env.pool.query(`update rpx.applications set javascript = null, spec_hash = spec_hash || 'x' where alias = 'emp'`);
      // its dynamic actions that call functions would be refused on import; the row is changed directly here
      const anon = new Browser(env);
      const login = await anon.open(`${env.base}/login`);
      assert.doesNotMatch(login.body, /app\.js/);
      assert.equal((await anon.get(`${env.base}/app.js`)).statusCode, 404);
      // the next tests import through the builder again: put it back
      const spec = await exportSpec(env.pool, env.ws, 'emp');
      assert.equal(spec.javascript, undefined);
   });

   test('builder: JavaScript page lists functions and where they are used; save, syntax error, conflict, upload, remove', async () => {
      // restore the example's file first (the previous test removed it from the row)
      const emp = readFileSync(new URL('../examples/emp/app.yaml', import.meta.url), 'utf8').replace(/parsing_schema: \w+/, `parsing_schema: ${env.schema}`);
      const js = /^javascript: \|\n((?: {2}.*\n|\n)+)/m.exec(emp)![1].replace(/^ {2}/gm, '');
      let page = (await dev.open('/builder/apps/emp/javascript')).body;
      assert.match((await dev.open('/builder/apps/emp')).body, /href="\/builder\/apps\/emp\/javascript">[\s\S]*?JavaScript</);
      let r = await dev.post('/builder/apps/emp/javascript', { ...formFields(page), javascript: js });
      assert.equal(r.statusCode, 303);
      page = (await dev.open('/builder/apps/emp/javascript')).body;
      assert.match(page, /JavaScript disimpan: 1 fungsi terdaftar/);
      assert.match(page, /<th scope="row" class="r-mono">rapikan_nama<\/th><td><a href="\/builder\/apps\/emp\/pages\/2">halaman 2<\/a> \(rapikan_nama\)/);
      assert.match(page, /Unduh emp\.js/);
      const dl = await dev.get('/builder/apps/emp/javascript/download');
      assert.match(String(dl.headers['content-disposition']), /attachment; filename="emp\.js"/);
      assert.equal(dl.body, js);

      // a syntax error: 422, what was typed stays
      r = await dev.post('/builder/apps/emp/javascript', { ...formFields(page), javascript: `${js}\nfunction (` });
      assert.equal(r.statusCode, 422);
      assert.match(r.body, /JavaScript tidak disimpan/);
      assert.match(r.body, /javascript line \d+/);
      assert.match(r.body, /function \(<\/textarea>/);
      // removing the function a dynamic action calls is refused
      r = await dev.post('/builder/apps/emp/javascript', { ...formFields(page), javascript: '// kosong\n' });
      assert.equal(r.statusCode, 422);
      assert.match(r.body, /function rapikan_nama is not registered/);
      // a stale version
      r = await dev.post('/builder/apps/emp/javascript', { ...formFields(page), version: 'lama', javascript: js });
      assert.equal(r.statusCode, 409);
      assert.match(r.body, /sudah diubah developer lain/);

      // upload a .js file (multipart): it replaces the text box; CRLF and a BOM are tidied
      const cookie = [...dev.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
      const boundary = '----rpx' + Date.now();
      const part = (name: string, value: string) => `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`;
      const uploaded = `\uFEFF${js}rpx.define('kedua', () => {});\r\n`;
      const payload = Buffer.concat([Buffer.from(part('__csrf', dev.cookies.size ? field(page, '__csrf')! : '') + part('version', field(page, 'version')!) + part('javascript', 'diabaikan')),
         Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="app.js"\r\nContent-Type: text/javascript\r\n\r\n`), Buffer.from(uploaded), Buffer.from(`\r\n--${boundary}--\r\n`)]);
      r = await env.app.inject({ method: 'POST', url: '/builder/apps/emp/javascript', payload, headers: { cookie, 'content-type': `multipart/form-data; boundary=${boundary}` } });
      assert.equal(r.statusCode, 303, r.body.slice(0, 400));
      const spec = await exportSpec(env.pool, env.ws, 'emp');
      assert.equal(spec.javascript, `${js}rpx.define('kedua', () => {});\n`);
      assert.match(specToYaml(spec, { workspace: env.ws, exportedBy: 't' }), /^javascript: \|\n {2}\/\/ Rapikan nama/m);
      page = (await dev.open('/builder/apps/emp/javascript')).body;
      assert.match(page, /kedua<\/th><td><span class="r-muted">belum dipakai/);

      // the designer offers the registered functions for execute_javascript
      const designer = (await dev.open('/builder/apps/emp/pages/2?node=da:1')).body;
      assert.match(designer, /<option value="rapikan_nama" selected>rapikan_nama<\/option><option value="kedua">kedua<\/option>/);
      assert.match(designer, /<option value="lose_focus" selected>Item kehilangan fokus<\/option>/);
   });
});

declare global { var __rpxRan: boolean }
