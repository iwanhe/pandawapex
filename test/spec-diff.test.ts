import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import YAML from 'yaml';
import { addDeveloper, importApp } from '../src/cli/commands.ts';
import { diffLines, hunks, splitLines, summarize, tidy, unifiedText } from '../src/builder/spec-diff.ts';
import { exportSpec, specToYaml } from '../src/spec/export.ts';
import { Browser, field, setup, type Env } from './helpers.ts';

// Alat developer PR 3: Bandingkan versi (diff antar versi spec). Two entries of the import history side by side: a
// line diff (Myers) of the spec texts, tidied the way Ekspor writes them unless "teks persis" is chosen, and a summary of
// the pages and components that changed.
const PW = 'rahasia-dev-123';
let env: Env;
let appId: string;
before(async () => {
   env = await setup();
   await addDeveloper(env.pool, env.ws, 'admin', PW);
   appId = (await env.pool.query(`select a.id from rpx.applications a join rpx.workspaces w on w.id = a.workspace_id where w.name = $1 and a.alias = 'emp'`, [env.ws])).rows[0].id;
});
after(async () => { await env?.close(); });

async function devLogin() {
   const b = new Browser(env);
   const page = await b.get('/builder/login');
   await b.post('/builder/login', { __csrf: field(page.body, '__csrf')!, workspace: env.ws, username: 'admin', password: PW, return: '/builder' });
   return b;
}
const text = (body: string) => body.replace(/<[^>]+>/g, ' ').replace(/&gt;/g, '>').replace(/&#39;/g, "'").replace(/\s+/g, ' ');
const versions = async () => (await env.pool.query(
   'select id from rpx.app_versions where app_id = $1 order by imported_at desc, id desc', [appId])).rows.map(r => r.id as string);
const empText = () => readFileSync('examples/emp/app.yaml', 'utf8').replace(/parsing_schema: \w+/, `parsing_schema: ${env.schema}`);

describe('diff engine', () => {
   test('line diff: random texts are reproduced from the edit script on both sides', () => {
      let seed = 7;
      const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
      for (let t = 0; t < 400; t++) {
         const r = () => Array.from({ length: Math.floor(rnd() * 40) }, () => 'abcdef'[Math.floor(rnd() * 6)]);
         const a = r(), b = r();
         const ops = diffLines(a, b);
         assert.deepEqual(ops.filter(o => o.t !== '+').map(o => o.text), a);
         assert.deepEqual(ops.filter(o => o.t !== '-').map(o => o.text), b);
         assert.deepEqual(ops.filter(o => o.t !== '+').map(o => o.a), a.map((_, i) => i + 1));
         assert.deepEqual(ops.filter(o => o.t !== '-').map(o => o.b), b.map((_, i) => i + 1));
      }
   });

   test('line diff: shortest script; too many edits fall back to all removed, all added', () => {
      const ops = diffLines(['a', 'b', 'c', 'd'], ['a', 'x', 'c', 'd', 'e']);
      assert.deepEqual(ops.map(o => o.t + o.text), [' a', '-b', '+x', ' c', ' d', '+e']);
      const big = diffLines(['1', '2', '3'], ['4', '5', '6'], 1);
      assert.deepEqual(big.map(o => o.t), ['-', '-', '-', '+', '+', '+']);
      assert.deepEqual(diffLines([], []), []);
   });

   test('hunks and unified text: 3 lines of context, merged when close, numbers like diff -u', () => {
      const a = Array.from({ length: 30 }, (_, i) => `l${i + 1}`);
      const b = [...a];
      b[4] = 'L5'; b[7] = 'L8'; b.splice(25, 1);
      const hs = hunks(diffLines(a, b));
      assert.equal(hs.length, 2);
      assert.deepEqual([hs[0].aStart, hs[0].aLen, hs[0].bStart, hs[0].bLen], [2, 10, 2, 10]);
      assert.deepEqual([hs[1].aStart, hs[1].aLen, hs[1].bStart, hs[1].bLen], [23, 7, 23, 6]);
      const u = unifiedText(hs, 'lama', 'baru');
      assert.match(u, /^--- lama\n\+\+\+ baru\n@@ -2,10 \+2,10 @@\n l2\n/);
      assert.match(u, /\n-l5\n\+L5\n/);
      assert.match(u, /@@ -23,7 \+23,6 @@\n/);
      assert.equal(hunks(diffLines(a, a)).length, 0);
      assert.equal(unifiedText([], 'a', 'b'), '');
      assert.equal(hunks(diffLines(a, b), Infinity).length, 1, 'all lines: one hunk');
      // a pure insertion at the top: the empty old side starts at line 0
      const ins = hunks(diffLines(['x'], ['new', 'x']), 0);
      assert.deepEqual([ins[0].aStart, ins[0].aLen, ins[0].bStart, ins[0].bLen], [0, 0, 1, 1]);
   });

   test('tidy: comments, key order and quoting are not changes; text that does not parse is kept as it is', () => {
      const a = tidy('# diekspor 2026-12-01\napp: x\nname: "Satu"\npages: [ { page: 1, name: A } ]\n');
      const b = tidy('# diekspor 2026-12-27\nname: Satu\napp: x\npages:\n  - name: A\n    page: 1\n');
      assert.deepEqual(a.doc, { app: 'x', name: 'Satu', pages: [{ page: 1, name: 'A' }] });
      assert.equal(summarize(a.doc!, b.doc!).length, 0);
      assert.doesNotMatch(a.text, /diekspor/);
      const bad = tidy('app: [x\n');
      assert.equal(bad.doc, null);
      assert.equal(bad.text, 'app: [x\n');
      assert.deepEqual(splitLines('a\r\nb\n'), ['a', 'b']);
   });

   test('summary: pages and components added, removed, changed (with the properties), order, maps of objects', () => {
      const a = {
         name: 'Lama', lovs: { DEP: { sql: 'select 1' }, OLD: { static: [] } },
         pages: [
            { page: 1, name: 'Beranda', regions: [{ static_id: 'r1', title: 'Satu', items: [{ name: 'P1_A', label: 'A' }, { name: 'P1_B' }] }] },
            { page: 2, name: 'Hapus saya' },
         ],
      };
      const b = {
         name: 'Baru', lovs: { DEP: { sql: 'select 2' }, NEW: { static: [] } },
         pages: [
            { page: 1, name: 'Beranda', regions: [{ static_id: 'r1', title: 'Satu', items: [{ name: 'P1_B' }, { name: 'P1_A', label: 'A!', help: 'x' }, { name: 'P1_C' }] }] },
            { page: 3, name: 'Baru', title: 'Halaman baru' },
         ],
      };
      const s = summarize(a, b).map(c => `${c.kind} ${c.path.join(' > ')}${c.props.length ? ` (${c.props.join(', ')})` : ''}`);
      assert.deepEqual(s, [
         'change Aplikasi (name)',
         'add LOV NEW',
         'change LOV DEP (sql)',
         'remove LOV OLD',
         'add Halaman 3 · Halaman baru',
         'change Halaman 1 · Beranda > Region r1 (urutan items)',
         'add Halaman 1 · Beranda > Region r1 > Item P1_C',
         'change Halaman 1 · Beranda > Region r1 > Item P1_A (label, help)',
         'remove Halaman 2 · Hapus saya',
      ]);
      // a list without a usable id field (duplicates) is one property
      assert.deepEqual(summarize({ x: [{ name: 'a' }, { name: 'a' }] }, { x: [{ name: 'a' }] }), [{ kind: 'change', path: ['Aplikasi'], props: ['x'] }]);
   });
});

describe('Bandingkan versi (builder)', () => {
   test('one version: nothing to compare, no compare buttons on the application page', async () => {
      const b = await devLogin();
      const home = await b.get('/builder/apps/emp');
      assert.equal(home.statusCode, 200);
      assert.doesNotMatch(home.body, /Bandingkan versi/);
      const r = await b.get('/builder/apps/emp/versions/diff');
      assert.equal(r.statusCode, 200);
      assert.match(text(r.body), /Belum ada versi lain untuk dibandingkan/);
   });

   test('two versions: summary per component, line diff, download, buttons on the application page', async () => {
      const doc = YAML.parse(empText());
      doc.name = 'Data Karyawan v2';
      const form = doc.pages.find((p: { page: number }) => p.page === 2);
      form.regions[0].items.find((i: { name: string }) => i.name === 'P2_NAMA').help = 'Sesuai KTP.';
      doc.pages.push({ page: 99, name: 'Catatan', regions: [{ static_id: 'catatan', title: 'Catatan', type: 'static', source: { html: '<p>Baru</p>' } }] });
      await importApp(env.pool, env.ws, YAML.stringify(doc), 'budi');
      const [v2, v1] = await versions();

      const b = await devLogin();
      const home = await b.get('/builder/apps/emp');
      assert.match(home.body, /href="\/builder\/apps\/emp\/versions\/diff">/);
      assert.ok(home.body.includes(`/builder/apps/emp/versions/diff?from=${v1}&amp;to=${v2}`), 'Bandingkan on the newest row');

      const r = await b.get('/builder/apps/emp/versions/diff');
      assert.equal(r.statusCode, 200);
      const t = text(r.body);
      assert.match(t, /Diubah Aplikasi \( name \)/);
      assert.match(t, /Ditambah Halaman 99 · Catatan/);
      assert.match(t, /Diubah Halaman 2 · \S.* › , Region form › , Item P2_NAMA \( help \)/);
      assert.match(t, /\+\d+ baris ditambah, −1 baris dihapus/, 'hand-written order vs YAML.stringify: tidied, so only real changes');
      assert.match(r.body, /<option value="[^"]+" selected>[^<]+· budi \(aktif\)<\/option>/);
      assert.match(r.body, /class="r-diff__line r-diff__line--del">.*?<span class="r-sr-only">dihapus: <\/span>name: Data Karyawan</);
      assert.match(r.body, /class="r-diff__line r-diff__line--add">.*?<span class="r-sr-only">ditambah: <\/span>name: Data Karyawan v2</);
      assert.match(r.body, /<th scope="rowgroup" colspan="3">Baris \d+–\d+ → \d+–\d+<\/th>/);

      const dl = await b.get(`/builder/apps/emp/versions/diff?from=${v1}&to=${v2}&format=diff`);
      assert.equal(dl.statusCode, 200);
      assert.match(String(dl.headers['content-type']), /^text\/x-diff/);
      assert.match(String(dl.headers['content-disposition']), /attachment; filename="emp-\d{14}-\d{14}\.diff"/);
      assert.match(dl.body, /^--- emp \d{14}\n\+\+\+ emp \d{14}\n@@ -\d+(,\d+)? \+\d+(,\d+)? @@\n/);
      assert.match(dl.body, /\n-name: Data Karyawan\n\+name: Data Karyawan v2\n/);

      const all = await b.get(`/builder/apps/emp/versions/diff?from=${v1}&to=${v2}&ctx=all`);
      const rows = (all.body.match(/class="r-diff__line[ "]/g) ?? []).length;
      assert.ok(rows > 1000, `all lines shown (${rows})`);
      assert.match(all.body, /<option value="all" selected>/);
   });

   test('raw text vs tidied; a comment-only change; same version twice; the older one as new', async () => {
      const [v2, v1] = await versions();
      const t2 = (await env.pool.query('select spec from rpx.app_versions where id = $1', [v2])).rows[0].spec as string;
      await importApp(env.pool, env.ws, `# catatan rilis: tidak ada perubahan isi\n${t2}`, 'budi');
      const [v3] = await versions();
      const b = await devLogin();
      const tidyR = await b.get(`/builder/apps/emp/versions/diff?from=${v2}&to=${v3}`);
      assert.match(text(tidyR.body), /Tidak ada perbedaan\./);
      assert.match(text(tidyR.body), /Kedua versi sama/);
      assert.doesNotMatch(tidyR.body, /Unduh \.diff/);
      const rawR = await b.get(`/builder/apps/emp/versions/diff?from=${v2}&to=${v3}&mode=raw`);
      assert.match(text(rawR.body), /\+1 baris ditambah, −0 baris dihapus/);
      assert.match(text(rawR.body), /Isinya sama; yang berbeda hanya penulisan/);
      assert.match(rawR.body, /ditambah: <\/span># catatan rilis/);

      const raw12 = await b.get(`/builder/apps/emp/versions/diff?from=${v1}&to=${v2}&mode=raw`);
      const n = (s: string) => Number(/\+(\d[\d.]*) baris ditambah/.exec(text(s))![1].replace(/\./g, ''));
      const tidy12 = await b.get(`/builder/apps/emp/versions/diff?from=${v1}&to=${v2}`);
      assert.ok(n(raw12.body) > n(tidy12.body) * 5, 'formatting differences only show in the raw text');

      const same = await b.get(`/builder/apps/emp/versions/diff?from=${v2}&to=${v2}`);
      assert.match(text(same.body), /Versi yang sama dipilih dua kali/);
      const back = await b.get(`/builder/apps/emp/versions/diff?from=${v2}&to=${v1}`);
      assert.match(text(back.body), /Versi baru lebih tua dari versi lama/);
      assert.ok(back.body.includes(`/builder/apps/emp/versions/diff?from=${v1}&amp;to=${v2}`), 'Tukar');
      // only "to": compared with the version before it
      const onlyTo = await b.get(`/builder/apps/emp/versions/diff?to=${v2}`);
      assert.match(onlyTo.body, new RegExp(`<option value="${v1}" selected>`));
   });

   test('BUG-018: a builder save after a hand-written import shows only what changed, not written-out defaults', async () => {
      // the hand-written emp spec writes dialog_size md, col_span 12, sort dir asc and leaves error_msg out; Ekspor
      // drops or fills those, so the first builder save used to show 9 changes and ~270 lines for one label
      await importApp(env.pool, env.ws, empText().replace(/^app: emp$/m, 'app: emp3'), 'cli');
      const spec = await exportSpec(env.pool, env.ws, 'emp3') as unknown as { pages: { page: number; regions: { items?: { name: string; label?: string }[] }[] }[] };
      spec.pages.find(p => p.page === 2)!.regions[0].items!.find(i => i.name === 'P2_NAMA')!.label = 'Nama karyawan';
      await importApp(env.pool, env.ws, specToYaml(spec as never, { workspace: env.ws, exportedBy: 'dev:admin' }), 'dev:admin');
      const b = await devLogin();
      const r = await b.get('/builder/apps/emp3/versions/diff');
      const t = text(r.body);
      assert.match(t, /\+1 baris ditambah, −1 baris dihapus\./, t.slice(t.indexOf('Ringkasan'), t.indexOf('Ringkasan') + 300));
      const items = r.body.match(/<li>\s*<span class="r-badge/g) ?? [];
      assert.equal(items.length, 1, 'one change in the summary');
      assert.match(t, /Diubah Halaman 2 · \S.* › , Region form › , Item P2_NAMA \( label \)/);
      assert.doesNotMatch(t.slice(t.indexOf('Ringkasan perubahan'), t.indexOf('Unduh .diff')), /dialog_size|col_span|urutan authorization|error_msg/);
      assert.doesNotMatch(t, /dirapikan seadanya/);
      // the stored texts are untouched and no temporary application is left behind
      const left = await env.pool.query(`select count(*)::int as n from rpx.applications where alias like 'rpxdiff-%'`);
      assert.equal(left.rows[0].n, 0);
      // a version this engine cannot import any more (schema not in the workspace) is still compared, with a note
      const [, v1] = (await env.pool.query(`select v.id from rpx.app_versions v join rpx.applications a on a.id = v.app_id
         where a.alias = 'emp3' order by v.imported_at desc, v.id desc`)).rows.map(x => x.id as string);
      await env.pool.query(`update rpx.app_versions set spec = replace(spec, 'parsing_schema: ${env.schema}', 'parsing_schema: hilang') where id = $1`, [v1]);
      const rough = await b.get('/builder/apps/emp3/versions/diff');
      assert.equal(rough.statusCode, 200);
      assert.match(text(rough.body), /Sebagian versi dirapikan seadanya/);
      assert.match(text(rough.body), /Item P2_NAMA \( label \)/);
   });

   test('security: unknown or foreign version ids 404, unknown application 404, signed out → login', async () => {
      const b = await devLogin();
      assert.equal((await b.get('/builder/apps/emp/versions/diff?from=abc')).statusCode, 404);
      assert.equal((await b.get('/builder/apps/emp/versions/diff?to=00000000-0000-0000-0000-000000000000')).statusCode, 404);
      assert.equal((await b.get('/builder/apps/emp/versions/diff?from=a&from=b')).statusCode, 404);
      // a version of another application (same workspace)
      await importApp(env.pool, env.ws, empText().replace(/^app: emp$/m, 'app: emp2'), 'test');
      const other = (await env.pool.query(`select v.id from rpx.app_versions v join rpx.applications a on a.id = v.app_id where a.alias = 'emp2'`)).rows[0].id;
      const r = await b.get(`/builder/apps/emp/versions/diff?from=${other}`);
      assert.equal(r.statusCode, 404);
      assert.match(text(r.body), /Versi tidak ditemukan/);
      const [mine] = await versions();
      assert.equal((await b.get('/builder/apps/emp9/versions/diff')).statusCode, 404);
      const out = new Browser(env);
      const anon = await out.get(`/builder/apps/emp/versions/diff?to=${mine}`);
      assert.equal(anon.statusCode, 303);
      assert.match(String(anon.headers.location), /^\/builder\/login/);
   });
});
