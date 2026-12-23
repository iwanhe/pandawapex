import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { clientKeys, T, withUiLang } from '../src/engine/ui-text.ts';
import { EN } from '../src/engine/ui-text-en.ts';
import { Browser, field, formFields, setup, type Env } from './helpers.ts';

// Paket B: the engine's own texts (buttons, report toolbar, pagination, built-in messages, login and error pages, the
// browser script) follow the language of the page. Written in Indonesian in T('...'), translated in ui-text-en.ts.
const EMP = readFileSync(new URL('../examples/emp/app.yaml', import.meta.url), 'utf8');
const SRC = join(import.meta.dirname, '../src');
const sources = [
   ...readdirSync(join(SRC, 'engine')).filter(f => f.endsWith('.ts') && !f.startsWith('ui-text')).map(f => join(SRC, 'engine', f)),
   join(SRC, 'client', 'rpx.js'),
];

describe('the catalog', () => {
   test("every T('...') in the engine and the browser script has an English text", () => {
      const missing: string[] = [];
      for (const f of sources) {
         for (const k of clientKeys(readFileSync(f, 'utf8'))) {
            // a text without words (e.g. "%0 %1–%2") reads the same in English
            if (!Object.hasOwn(EN, k) && /\p{L}/u.test(k.replace(/%\d/g, ''))) missing.push(`${f.slice(SRC.length + 1)}: ${k}`);
         }
      }
      assert.deepEqual(missing, []);
   });

   test('texts reached through a variable are in the catalog too', () => {
      for (const k of ['utama', 'publik', 'pribadi', 'Filter', 'Sorotan', 'Anda tidak berhak menambah baris di grid ini.',
         'Anda tidak berhak mengubah baris di grid ini.', 'Anda tidak berhak menghapus baris di grid ini.']) assert.ok(Object.hasOwn(EN, k), k);
   });

   test('an English text keeps every %n of the Indonesian one', () => {
      const marks = (s: string) => [...new Set(s.match(/%\d/g) ?? [])].sort().join(',');
      const wrong = Object.entries(EN).filter(([k, v]) => marks(k) !== marks(v)).map(([k]) => k);
      assert.deepEqual(wrong, []);
   });
});

describe('T', () => {
   test('Indonesian outside a request; English inside one; values in place of %n; a context after || never shows', () => {
      assert.equal(T('Cari'), 'Cari');
      assert.equal(T('Kolom||filter'), 'Kolom');
      assert.equal(T('Baris %0–%1 dari %1', 1, 5), 'Baris 1–5 dari 5');
      withUiLang('en', () => {
         assert.equal(T('Cari'), 'Search');
         assert.equal(T('Kolom||filter'), 'Column');
         assert.equal(T('Baris %0–%1 dari %1', 1, 5), 'Rows 1–5 of 5');
         assert.equal(T('Teks yang tidak ada di katalog'), 'Teks yang tidak ada di katalog');
      });
      withUiLang('en-GB', () => assert.equal(T('Simpan'), 'Save'), {});
      withUiLang('id', () => assert.equal(T('Simpan'), 'Simpan'));
   });

   test("the application's own wording wins, in any language", () => {
      withUiLang('en', () => assert.equal(T('Atur ulang'), 'Clear'), { 'Atur ulang': 'Clear' });
      withUiLang('id', () => assert.equal(T('Atur ulang'), 'Kosongkan'), { 'Atur ulang': 'Kosongkan' });
   });
});

let env: Env;
before(async () => { env = await setup(EMP); });
after(async () => { await env?.close(); });

async function as(lang: string, user = 'iwan'): Promise<Browser> {
   const b = new Browser(env);
   b.headers['accept-language'] = lang;
   await b.login(user);
   return b;
}
const uiBlock = (body: string) => {
   const m = /<script type="application\/json" id="rpx-ui">([^<]*)<\/script>/.exec(body);
   return m ? JSON.parse(m[1]) as Record<string, string> : null;
};

describe('the emp example', () => {
   test('in English: header, report toolbar, pagination; the browser script gets its texts', async () => {
      const b = await as('en');
      const page = (await b.open(`${env.base}/1`)).body;
      assert.match(page, /Sign out<\/button>/);
      assert.match(page, /aria-label="Show or hide navigation"/);
      assert.match(page, />Search<\/button>/);
      assert.match(page, /placeholder="Search…"/);
      assert.match(page, /<\/svg> Filter<\/summary>/);
      assert.match(page, />Apply<\/button>/);
      assert.match(page, /<\/svg> Groups &amp; totals<\/summary>/);
      assert.match(page, />Rows 1–\d+/);
      assert.doesNotMatch(page, />Cari<|Atur ulang|Keluar|Baris \d/);
      const ui = uiBlock(page)!;
      assert.equal(ui['Tutup dialog'], 'Close dialog');
      assert.equal(ui['Perubahan di grid belum disimpan dan akan hilang. Lanjutkan?'], 'The grid has unsaved changes that will be lost. Continue?');
      assert.ok(!('Simpan perubahan' in ui), 'only the texts of the browser script');
   });

   test('in Indonesian: the same texts as before, and no block for the browser script', async () => {
      const b = await as('id');
      const page = (await b.open(`${env.base}/1`)).body;
      assert.match(page, /Keluar<\/button>/);
      assert.match(page, />Cari<\/button>/);
      assert.match(page, />Baris 1–\d+/);
      assert.equal(uiBlock(page), null);
   });

   test('built-in validation messages and the error summary', async () => {
      const b = await as('en');
      const form = (await b.open(`${env.base}/2?clear=2`)).body;
      const bad = await b.post(`${env.base}/2`, { ...formFields(form), P2_NAMA: '', P2_GAJI: 'banyak', REQUEST: 'SIMPAN' });
      assert.match(bad.body, /errors need to be corrected/);
      assert.match(bad.body, /Full name is required\./);
      assert.doesNotMatch(bad.body, /wajib diisi|kesalahan perlu diperbaiki/);
   });

   test('the login page and a wrong password; the error page', async () => {
      const b = new Browser(env);
      b.headers['accept-language'] = 'en';
      const page = (await b.open(`${env.base}/1`)).body;
      assert.match(page, /<h1 class="r-region__title">Sign in<\/h1>/);
      assert.match(page, />Username<\/label>/);
      assert.match(page, />Password<\/label>/);
      assert.match(page, /<title>Sign in · /);
      const r = await b.post(`${env.base}/login`, { __csrf: field(page, '__csrf')!, username: 'iwan', password: 'salah-sekali', return: `${env.base}/1` });
      assert.match(r.body, /Wrong username or password\./);
      const missing = await (await as('en')).get(`${env.base}/999`);
      assert.equal(missing.statusCode, 404);
      assert.match(missing.body, /<html lang="en">/);
      assert.match(missing.body, /Page not found/);
      assert.match(missing.body, /Code: 404/);
   });

   test("a developer's wording in translations replaces a built-in text", async () => {
      const own = EMP.replace(/\ntranslations:\n  en:\n/, '\ntranslations:\n  en:\n    Cari: Find\n');
      assert.notEqual(own, EMP, 'the example has an English translations block');
      const env2 = await setup(own);
      try {
         const b = new Browser(env2);
         b.headers['accept-language'] = 'en';
         await b.login('iwan');
         assert.match((await b.open(`${env2.base}/1`)).body, />Find<\/button>/);
      } finally { await env2.close(); }
   });
});
