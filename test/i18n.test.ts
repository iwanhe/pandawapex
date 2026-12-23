import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { exportSpec } from '../src/spec/export.ts';
import { parseSpec } from '../src/spec/import.ts';
import { i18nOf, pickLang, translator } from '../src/engine/i18n.ts';
import { loadApp } from '../src/engine/model.ts';
import { collectTexts } from '../src/engine/i18n.ts';
import { addDeveloper } from '../src/cli/commands.ts';
import { Browser, field, formFields, setup, type Env } from './helpers.ts';

// Paket B: translations. The emp example is written in Indonesian with English translations, and four text messages
// read from PL/pgSQL (rpx_rt.msg) and from HTML (&APP_TEXT$NAME.). A user picks ID or EN; the browser's language is
// used until they do.
const EMP = readFileSync(new URL('../examples/emp/app.yaml', import.meta.url), 'utf8');
const PROBE = `
  - page: 20
    name: Uji bahasa
    regions:
      - static_id: uji
        title: Uji
        type: dynamic_content
        source:
          plpgsql: |
            return rpx_rt.esc(coalesce(:APP_LANG, '-') || '|' || coalesce(rpx_rt.lang(), '-') || '|'
                   || rpx_rt.msg('SEJAK', '01-02-2003') || '|' || rpx_rt.msg('tidak_ada') || '|' || rpx_rt.msg('sejak'));
`;
const htmlLang = (body: string) => /<html lang="([^"]+)">/.exec(body)?.[1];
const h1 = (body: string) => /<h1>([^<]*)<\/h1>/.exec(body)?.[1];
const navLabels = (body: string) => [...body.matchAll(/<span class="r-nav__label">([^<]*)<\/span>/g)].map(m => m[1]);

let env: Env;
before(async () => { env = await setup(`${EMP}${PROBE}`); });
after(async () => { await env?.close(); });

async function as(user: string, lang?: string): Promise<Browser> {
   const b = new Browser(env);
   if (lang) b.headers['accept-language'] = lang;
   await b.login(user);
   return b;
}

describe('spec', () => {
   test('languages, translations and text messages come back from export as written', async () => {
      const spec = await exportSpec(env.pool, env.ws, 'emp');
      assert.deepEqual(spec.languages, { primary: 'id', available: ['id', 'en'] });
      assert.equal(spec.translations!.en.Karyawan, 'Employees');
      assert.deepEqual(spec.text_messages!.SEJAK, { id: 'sejak %0', en: 'since %0' });
   });

   test('mistakes are refused', () => {
      const head = EMP.replace(/\nlanguages:[\s\S]*?\nnavigation:/, '\nnavigation:');
      const cases: [string, RegExp][] = [
         ['languages: { primary: id, available: [en] }', /languages.available must include the primary language "id"/],
         ['translations: { id: { Karyawan: Karyawan } }', /translations.id: the spec is already written in the primary language/],
         ['translations: { fr: { Karyawan: Employés } }', /translations.fr: "fr" is not in languages.available/],
         ['languages: { primary: id, available: [id, en] }\ntext_messages: { SALAM: { en: Hello } }', /text_messages.SALAM: needs a text in the primary language "id"/],
         ['languages: { primary: id, available: [id, en] }\ntext_messages: { SALAM: { id: Halo, fr: Salut } }', /text_messages.SALAM: "fr" is not in languages.available/],
         ['text_messages: { salam: { id: Halo } }', /text_messages/],
      ];
      for (const [block, re] of cases) assert.throws(() => parseSpec(head.replace('\nnavigation:', `\n${block}\nnavigation:`)), re, block);
   });
});

describe('choosing the language', () => {
   const i = i18nOf({ primary: 'id', available: ['id', 'en'] });
   test('the choice first, then the browser (by preference, by base language), then the primary language', () => {
      assert.equal(pickLang(i, 'en', 'id'), 'en');
      assert.equal(pickLang(i, 'fr', 'en'), 'en', 'a cookie for a language not offered is ignored');
      assert.equal(pickLang(i, undefined, 'fr-FR, en-US;q=0.8, id;q=0.5'), 'en');
      assert.equal(pickLang(i, undefined, 'id;q=0.4, en;q=0.9'), 'en');
      assert.equal(pickLang(i, undefined, 'de, fr'), 'id');
      assert.equal(pickLang(i, undefined, undefined), 'id');
      assert.equal(pickLang(i, undefined, 'en;q=0'), 'id');
   });
   test('a whole text is translated; an empty translation keeps the original; &APP_TEXT$NAME. is the message', () => {
      const j = i18nOf({ primary: 'id', available: ['id', 'en'], translations: { en: { Karyawan: 'Employees', Simpan: '' } }, messages: { HALO: { id: 'Halo', en: 'Hello' } } });
      const en = translator(j, 'en'), id = translator(j, 'id');
      assert.equal(en('Karyawan'), 'Employees');
      assert.equal(en('Karyawan baru'), 'Karyawan baru', 'only whole texts');
      assert.equal(en('Simpan'), 'Simpan');
      assert.equal(en('<p>&APP_TEXT$HALO.</p>'), '<p>Hello</p>');
      assert.equal(id('<p>&APP_TEXT$halo. &APP_TEXT$TIDAK_ADA.</p>'), '<p>Halo TIDAK_ADA</p>');
   });
});

describe('the emp example in English', () => {
   test('the browser asks for English: page, menu, report, buttons, html lang; the switch shows both, EN current', async () => {
      const b = await as('iwan', 'en-US,en;q=0.9');
      const page = (await b.open(`${env.base}/1`)).body;
      assert.equal(htmlLang(page), 'en');
      assert.equal(h1(page), 'Employees');
      assert.match(page, /<title>Employees · Employee Data<\/title>/);
      assert.deepEqual(navLabels(page).slice(0, 4), ['Employees', 'Find employees', 'Directory', 'Summary']);
      assert.match(page, />Add employee</);
      assert.match(page, />Position</, 'column heading');
      assert.match(page, /<nav class="r-lang" aria-label="Bahasa \/ Language"><ul><li><a href="[^"]*\/language\?l=id&amp;return=[^"]*" lang="id" hreflang="id" title="Bahasa Indonesia">ID<\/a><\/li><li><a [^>]*lang="en" [^>]*aria-current="true">EN<\/a>/);
   });

   test('without a choice and without English in the browser: Indonesian', async () => {
      const b = await as('iwan', 'de-DE');
      const page = (await b.open(`${env.base}/1`)).body;
      assert.equal(htmlLang(page), 'id');
      assert.equal(h1(page), 'Karyawan');
   });

   test('the choice is remembered (cookie for this application) and wins over the browser; back to where the user was', async () => {
      const b = await as('iwan', 'en');
      const r = await b.get(`${env.base}/language?l=id&return=${encodeURIComponent(`${env.base}/5`)}`);
      assert.equal(r.statusCode, 303);
      assert.equal(r.headers.location, `${env.base}/5`);
      assert.match(String(r.headers['set-cookie']), /rpx_lang=id; Max-Age=31536000; Path=\/r\/[^/]+\/emp; HttpOnly; SameSite=Lax/);
      assert.equal(h1((await b.open(`${env.base}/5`)).body), 'Ringkasan');
      await b.get(`${env.base}/language?l=en&return=${encodeURIComponent('https://example.com/')}`).then(x => {
         assert.equal(x.headers.location, `${env.base}/1`, 'a return address outside the application goes home');
      });
      assert.equal((await b.get(`${env.base}/language?l=fr`)).statusCode, 400);
      assert.equal(h1((await b.open(`${env.base}/5`)).body), 'Summary');
   });

   test('the login page is translated before signing in, and its switch comes back to the login page', async () => {
      const b = new Browser(env);
      b.headers['accept-language'] = 'en';
      const page = (await b.open(`${env.base}/1`)).body;
      assert.equal(htmlLang(page), 'en');
      assert.match(page, /class="r-login__brand">[\s\S]*Employee Data/);
      assert.match(page, /<nav class="r-lang r-lang--login"/);
      const to = /href="([^"]*\/language\?l=id[^"]*)"/.exec(page)![1].replace(/&amp;/g, '&');
      const r = await b.get(to);
      assert.match(String(r.headers.location), new RegExp(`^${env.base}/login\\?return=`));
   });

   test('forms: labels, help, static list values, validation and success messages; stored values unchanged', async () => {
      const b = await as('iwan', 'en');
      const form = (await b.open(`${env.base}/2?clear=2`)).body;
      assert.match(form, />Full name</);
      assert.match(form, /Type the date like 13-12-2026/);
      assert.match(form, /value="TETAP"[^>]*>[^<]*<span[^>]*>Permanent<|value="TETAP"[\s\S]{0,200}?>Permanent</);
      const bad = await b.post(`${env.base}/2`, { ...formFields(form), P2_NAMA: 'Uji Bahasa', P2_TGL_MASUK: '01-01-2099', P2_GAJI: '5000000', P2_STATUS_KERJA: 'TETAP', REQUEST: 'SIMPAN' });
      assert.match(bad.body, /The start date cannot be in the future\./);
      const ok = await b.post(`${env.base}/2`, { ...formFields(bad.body), P2_TGL_MASUK: '01-01-2020', REQUEST: 'SIMPAN' });
      assert.ok(ok.statusCode < 400, ok.body.slice(0, 300));
      const row = (await env.pool.query(`select status_kerja from ${env.schema}.karyawan where nama = 'Uji Bahasa'`)).rows[0];
      assert.equal(row.status_kerja, 'TETAP');
      const after = (await b.open(String(ok.headers.location ?? `${env.base}/1`))).body;
      assert.match(after, /Employee Uji Bahasa saved\./);
   });

   test('text messages: rpx_rt.msg in PL/pgSQL, &APP_TEXT$NAME. in HTML, :APP_LANG; the error handling function too', async () => {
      const en = await as('iwan', 'en');
      assert.match((await en.open(`${env.base}/20`)).body, /en\|en\|since 01-02-2003\|TIDAK_ADA\|since/);
      assert.match((await en.open(`${env.base}/3`)).body, /Questions about this application\? Contact the KCSI IT team\./);
      assert.match((await en.open(`${env.base}/5`)).body, /The five longest-serving active employees:[\s\S]*?<\/strong>, since \d\d-\d\d-\d{4}/);
      const id = await as('iwan', 'id');
      assert.match((await id.open(`${env.base}/20`)).body, /id\|id\|sejak 01-02-2003\|/);
      assert.match((await id.open(`${env.base}/3`)).body, /Ada pertanyaan tentang aplikasi ini\? Hubungi tim IT KCSI\./);

      // grid page 7 in English: deleting a department that still has people
      const g = await en.open(`${env.base}/7`);
      const at = g.body.indexOf('data-grid="grid_departemen"');
      const rows = [...g.body.slice(at).matchAll(/<tr data-row data-pk="([^"]+)" data-rv="([^"]+)"[^>]*>([\s\S]*?)<\/tr>/g)];
      const keu = rows.find(m => /data-col="NAMA" data-value="Keuangan"/.test(m[3]))!;
      const pk = keu[1].replace(/&quot;/g, '"');
      const save = await env.app.inject({
         method: 'POST', url: `${env.base}/7/region/grid_departemen/grid`,
         payload: { __csrf: field(g.body, '__csrf'), changes: [{ id: pk, op: 'delete', pk, rv: keu[2] }] },
         headers: { cookie: [...en.cookies].map(([k, v]) => `${k}=${v}`).join('; '), 'content-type': 'application/json', 'accept-language': 'en' },
      });
      assert.equal(JSON.parse(save.body).problems[0].message, 'Other data still uses this record, so it cannot be deleted or changed yet.');
   });

   test('every text a user reads is listed for translation, and the example has all of them in English', async () => {
      const app = (await loadApp(env.pool, env.ws, 'emp'))!;
      const texts = collectTexts(app);
      for (const t of ['Data Karyawan', 'Karyawan', 'Masuk #TGL#', 'Permanent'.replace('Permanent', 'Tetap'), 'Simpan', 'Belum ada karyawan aktif.']) assert.ok(texts.includes(t), t);
      assert.ok(!texts.includes('#NAMA#'), 'only placeholders: nothing to translate');
      assert.ok(!texts.some(t => /^\s*select /i.test(t)), 'SQL is never a text');
      const missing = texts.filter(t => !app.i18n.translations.en[t] && !/^Uji/.test(t));
      assert.deepEqual(missing, []);
   });
});

describe('builder: Terjemahan', () => {
   async function developer(e: Env) {
      await addDeveloper(e.pool, e.ws, 'admin', 'rahasia-123').catch(() => {});
      const dev = new Browser(e);
      const page = await dev.get('/builder/login');
      await dev.post('/builder/login', { __csrf: field(page.body, '__csrf')!, workspace: e.ws, username: 'admin', password: 'rahasia-123', return: '/builder' });
      return dev;
   }
   const rows = (body: string) => [...body.matchAll(/<label for="(tr-\d+)" class="r-tr-source" lang="id">([^<]*)<\/label>[\s\S]*?id="\1" name="t"(?: rows="\d+")?(?: value="([^"]*)")?/g)].map(m => ({ id: m[1], text: m[2], value: m[3] ?? '' }));

   test('the list with progress; only the untranslated ones; saving one text, clearing another; checks', async () => {
      const dev = await developer(env);
      const home = (await dev.open('/builder/apps/emp')).body;
      assert.match(home, /href="\/builder\/apps\/emp\/translations">[\s\S]*?Terjemahan</);
      const page = (await dev.open('/builder/apps/emp/translations')).body;
      assert.match(page, /<option value="en" selected>English \(en\)<\/option>/);
      const total = /<strong>(\d+) dari (\d+)<\/strong> teks sudah diterjemahkan ke English/.exec(page)!;
      assert.ok(Number(total[2]) > 100);
      assert.match(page, /<progress class="r-meter" max="\d+" value="\d+" aria-labelledby="tr-progress">/);
      const first = rows(page);
      assert.equal(first.length, 50, 'fifty per page');
      assert.deepEqual(first[0], { id: 'tr-0', text: 'Data Karyawan', value: 'Employee Data' });

      // the probe page's texts are not translated yet
      const open = (await dev.open('/builder/apps/emp/translations?lang=en&open=1')).body;
      assert.deepEqual(rows(open).map(r => r.text), ['Uji bahasa', 'Uji']);

      const form = formFields(open);
      const post = await dev.post('/builder/apps/emp/translations?lang=en&open=1&p=1', { ...form, k: ['Uji bahasa', 'Uji'], t: ['Language test', ''] });
      assert.equal(post.statusCode, 303);
      const after = (await dev.open(String(post.headers.location))).body;
      assert.match(after, /1 terjemahan disimpan\./);
      assert.deepEqual(rows(after).map(r => r.text), ['Uji']);
      const spec = await exportSpec(env.pool, env.ws, 'emp');
      assert.equal(spec.translations!.en['Uji bahasa'], 'Language test');
      assert.equal(spec.translations!.en.Karyawan, 'Employees', 'other translations kept');

      const u = await as('iwan', 'en');
      assert.equal(h1((await u.open(`${env.base}/20`)).body), 'Language test');

      // clearing a translation: the original text again
      const back = await dev.post('/builder/apps/emp/translations?lang=en', { ...formFields(after), version: field(after, 'version')!, k: ['Uji bahasa'], t: [''] });
      assert.equal(back.statusCode, 303);
      assert.equal((await exportSpec(env.pool, env.ws, 'emp')).translations!.en['Uji bahasa'], undefined);

      // an old version: refused, what was typed stays
      const stale = await dev.post('/builder/apps/emp/translations?lang=en&open=1', { ...form, k: ['Uji'], t: ['Probe'] });
      assert.equal(stale.statusCode, 409);
      assert.match(stale.body, /Aplikasi sudah diubah developer lain\./);
      assert.match(stale.body, /value="Probe"/);
      // a broken form
      const bad = await dev.post('/builder/apps/emp/translations?lang=en', { ...formFields(after), version: field(after, 'version')!, k: ['A', 'B'], t: ['x'] });
      assert.equal(bad.statusCode, 400);
   });

   test('an application with one language: how to add one', async () => {
      const one = await setup(EMP.replace(/\nlanguages:[\s\S]*?\nnavigation:/, '\nnavigation:').replace(/rpx_rt\.msg\('[A-Z_]+'(, [^)]*\))?\)/g, "'x'").replace(/&APP_TEXT\$BANTUAN\./, 'Bantuan'));
      try {
         const dev = await developer(one);
         const page = (await dev.open('/builder/apps/emp/translations')).body;
         assert.match(page, /Belum ada bahasa lain/);
         assert.match(page, /available: \[id, en\]/);
      } finally {
         await one.close();
      }
   });
});

describe('an application with one language', () => {
   test('no switch, html lang of the primary language, English browsers see Indonesian', async () => {
      const one = await setup(EMP.replace(/\nlanguages:[\s\S]*?\nnavigation:/, '\nnavigation:').replace(/rpx_rt\.msg\('[A-Z_]+'(, [^)]*\))?\)/g, "'x'").replace(/&APP_TEXT\$BANTUAN\./, 'Bantuan'));
      try {
         const b = new Browser(one);
         b.headers['accept-language'] = 'en';
         await b.login('iwan');
         const page = (await b.open(`${one.base}/1`)).body;
         assert.equal(htmlLang(page), 'id');
         assert.doesNotMatch(page, /r-lang/);
         assert.equal(h1(page), 'Karyawan');
      } finally {
         await one.close();
      }
   });
});
