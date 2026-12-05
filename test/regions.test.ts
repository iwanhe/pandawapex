import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSpec, SpecError } from '../src/spec/import.ts';
import { initials } from '../src/engine/collection.ts';
import { Browser, setup, type Env } from './helpers.ts';

// A1 sesi 1: list, content_row and cards regions. Spec checks, rendering (escaping, links that respect authorization,
// paging, empty state) and the example on emp page 5. The browser side (layout, keyboard, axe) is e2e/regions.spec.ts.

const problems = (text: string) => {
   try { parseSpec(text); } catch (e) { if (e instanceof SpecError) return e.problems.join('\n'); throw e; }
   return '';
};
const page = (regions: string) => `
app: emp
name: Uji region
parsing_schema: demo_app
pages:
  - page: 1
    name: Satu
    regions:
${regions}
  - page: 2
    name: Dua
    regions:
      - { static_id: isi, type: static, items: [ { name: P2_ID, type: hidden } ] }
`;

describe('collection regions: spec checks', () => {
   const ok = `      - static_id: kartu
        type: cards
        source: { sql: "select 1 as id, 'A' as nama" }
        display: { title: "#NAMA#", link: { page: 2, items: { P2_ID: "#ID#" } }, per_row: 2 }
      - static_id: baris
        type: content_row
        source: { sql: "select 'A' as nama" }
        display: { title: "#NAMA#", initials: "#NAMA#" }
      - static_id: daftar
        type: list
        entries: [ { label: Dua, icon: users, target: { page: 2 } } ]
      - static_id: daftar_sql
        type: list
        source: { sql: "select 'A' as nama" }
        display: { title: "#NAMA#" }`;
   test('a valid spec with all three passes', () => assert.equal(problems(page(ok)), ''));

   const cases: [string, string, RegExp][] = [
      ['cards without source', `      - { static_id: k, type: cards, display: { title: x } }`, /k: cards needs source.sql/],
      ['cards without display', `      - { static_id: k, type: cards, source: { sql: "select 1" } }`, /k: cards needs display/],
      ['content_row with entries', `      - { static_id: k, type: content_row, source: { sql: "select 1" }, display: { title: x }, entries: [ { label: a } ] }`, /entries only apply to a list region/],
      ['list with both', `      - { static_id: k, type: list, source: { sql: "select 1" }, display: { title: x }, entries: [ { label: a } ] }`, /either source.sql \(with display\) or entries, not both/],
      ['list with neither', `      - { static_id: k, type: list }`, /either source.sql/],
      ['list from SQL without display', `      - { static_id: k, type: list, source: { sql: "select 1" } }`, /a list from source.sql needs display/],
      ['per_row on a list', `      - { static_id: k, type: list, source: { sql: "select 1" }, display: { title: x, per_row: 2 } }`, /per_row only applies to cards/],
      ['display on a report', `      - { static_id: k, type: classic_report, source: { sql: "select 1" }, display: { title: x } }`, /display only applies to list, content_row and cards/],
      ['items in cards', `      - { static_id: k, type: cards, source: { sql: "select 1" }, display: { title: x }, items: [ { name: P1_X, type: text } ] }`, /has no items or columns/],
      ['table source', `      - { static_id: k, type: cards, source: { table: karyawan }, display: { title: x } }`, /reads source.sql only|cards needs source.sql/],
      ['link to a missing page', `      - { static_id: k, type: cards, source: { sql: "select 1" }, display: { title: x, link: { page: 9 } } }`, /display.link: target page 9 does not exist/],
      ['link item on another page', `      - { static_id: k, type: cards, source: { sql: "select 1" }, display: { title: x, link: { page: 2, items: { P1_X: "1" } } } }`, /item P1_X is not on page 2/],
      ['entry to a missing page', `      - { static_id: k, type: list, entries: [ { label: a, target: { page: 7 } } ] }`, /entry "a": target page 7 does not exist/],
      ['entry with unknown authorization', `      - { static_id: k, type: list, entries: [ { label: a, authorization: siapa } ] }`, /entry "a".*siapa/],
      ['per_row 5', `      - { static_id: k, type: cards, source: { sql: "select 1" }, display: { title: x, per_row: 5 } }`, /per_row/],
      ['empty title', `      - { static_id: k, type: cards, source: { sql: "select 1" }, display: { title: "" } }`, /title/],
   ];
   for (const [name, region, re] of cases) {
      test(`rejected: ${name}`, () => assert.match(problems(page(region)), re));
   }

   test('initials: two words, by character, upper case', () => {
      assert.equal(initials('agus prasetyo'), 'AP');
      assert.equal(initials('  Dewi  '), 'D');
      assert.equal(initials('Ñoño Śrī Dédé'), 'ÑŚ');
      assert.equal(initials('😀 senyum'), '😀S');
   });
});

describe('collection regions: render', () => {
   let env: Env;
   before(async () => { env = await setup(); });
   after(async () => { await env?.close(); });

   test('emp page 5: cards per departemen, newest employees as content rows, shortcuts as a list', async () => {
      const b = new Browser(env);
      await b.login();
      const p = await b.open(`${env.base}/5`);
      assert.equal(p.statusCode, 200);
      // cards: one per departemen, with icon, subtitle, badge and body
      const cards = /<ul class="r-cards r-cards--3" role="list" aria-label="Departemen">([\s\S]*?)<\/ul>/.exec(p.body);
      assert.ok(cards, 'a 3-per-row card grid');
      assert.equal((cards[1].match(/<li class="r-card"/g) ?? []).length, 4, 'four departemen, no links');
      assert.match(cards[1], /<h3 class="r-card__title">Produksi<\/h3>/);
      assert.match(cards[1], /class="r-badge">\d+ orang</);
      assert.match(cards[1], /<p class="r-card__body">Gaji per bulan: Rp [\d.]+<\/p>/);
      assert.match(cards[1], /class="r-avatar r-avatar--md" aria-hidden="true"><svg class="r-icon"/, 'icon building-2');
      // content rows: five newest, title links to the form dialog, initials avatar, meta and badge
      const rows = /<ul class="r-crow" role="list" aria-label="Karyawan terbaru">([\s\S]*?)<\/ul>/.exec(p.body);
      assert.ok(rows);
      assert.equal((rows[1].match(/<li class="r-crow__row"/g) ?? []).length, 5);
      assert.match(rows[1], /<a class="r-stretch" href="\/r\/[^"]+\/emp\/2\?clear=2&amp;P2_EMPNO=\d+&amp;cs=[^"]+" data-dialog="md" data-dialog-title="Form karyawan">/);
      assert.match(rows[1], /r-avatar--text" aria-hidden="true">[A-Z]{1,2}</);
      assert.match(rows[1], /<span class="r-crow__meta">Masuk \d\d-\d\d-\d{4}<\/span>/);
      assert.match(rows[1], /<span class="r-badge">Tetap<\/span>/);
      assert.match(p.body, /Baris 1–5/, 'more than five employees: paging');
      // list: all four shortcuts for an SDM user, whole row is the link
      const list = /<ul class="r-list" role="list" aria-label="Pintasan">([\s\S]*?)<\/ul>/.exec(p.body);
      assert.ok(list);
      assert.deepEqual([...list[1].matchAll(/<span class="r-list__title">([^<]+)</g)].map(m => m[1]),
         ['Daftar karyawan', 'Tambah karyawan', 'Mutasi jabatan', 'Tentang aplikasi']);
      assert.match(list[1], /<a class="r-list__row r-list__row--link" href="\/r\/[^"]+\/emp\/2\?clear=2" data-dialog="md"/);
      // the navigation menu has the new page
      assert.match(p.body, /href="\/r\/[^"]+\/emp\/5"[^>]*>(?:(?!<\/a>)[\s\S])*Ringkasan<\/span><\/a>/);
   });

   test('a user without the SDM group: content rows stay but without links; list entries to closed pages are dropped', async () => {
      const b = new Browser(env);
      await b.login('tamu');
      const p = await b.open(`${env.base}/5`);
      assert.equal(p.statusCode, 200);
      const rows = /<ul class="r-crow"[^>]*>([\s\S]*?)<\/ul>/.exec(p.body)![1];
      assert.equal((rows.match(/<li class="r-crow__row"/g) ?? []).length, 5);
      assert.doesNotMatch(rows, /<a /, 'page 2 is for SDM: no link');
      const list = /<ul class="r-list"[^>]*>([\s\S]*?)<\/ul>/.exec(p.body)![1];
      assert.deepEqual([...list.matchAll(/<span class="r-list__title">([^<]+)</g)].map(m => m[1]), ['Daftar karyawan', 'Tentang aplikasi'],
         'Tambah (authorization) and Mutasi (page authorization) are gone');
   });

   test('paging: the second page of content rows', async () => {
      const b = new Browser(env);
      await b.login();
      const p = await b.open(`${env.base}/5?p_terbaru=2`);
      assert.equal(p.statusCode, 200);
      assert.match(p.body, /Baris 6–/);
      assert.match(p.body, /aria-label="Halaman sebelumnya"/);
   });

   test('values are text, never HTML; &ITEM. in the data is not expanded; an unknown icon becomes initials', async () => {
      await env.pool.query(`insert into ${env.schema}.departemen (nama, lokasi) values ('<img src=x onerror=alert(1)>', '&APP_USER.')`);
      try {
         const b = new Browser(env);
         await b.login();
         const p = await b.open(`${env.base}/5`);
         assert.match(p.body, /<h3 class="r-card__title">&lt;img src=x onerror=alert\(1\)&gt;<\/h3>/);
         assert.doesNotMatch(p.body, /<img src=x/);
         assert.match(p.body, /<p class="r-card__subtitle">&amp;APP_USER.<\/p>/, 'a value from the table stays as written');
      } finally {
         await env.pool.query(`delete from ${env.schema}.departemen where lokasi = '&APP_USER.'`);
      }
   });

   test('empty, error, unknown icon and app items in a template', async () => {
      const other = await setup(page(`      - static_id: kosong
        title: Kosong
        type: cards
        source: { sql: "select 1 as id where false" }
        display: { title: x }
        empty_text: Tidak ada kartu.
      - static_id: rusak
        type: content_row
        source: { sql: "select * from tidak_ada" }
        display: { title: x }
      - static_id: ikon
        type: list
        source: { sql: "select 'bukan-ikon' as ic, 'Satu dua' as nama" }
        display: { title: "#NAMA# untuk &APP_USER.", icon: "#IC#" }`));
      try {
         const b = new Browser(other);
         await b.login();
         const p = await b.open(`${other.base}/1`);
         assert.equal(p.statusCode, 200);
         assert.match(p.body, /<p class="r-empty__title">Belum ada data<\/p>\s*<p>Tidak ada kartu.<\/p>/);
         assert.match(p.body, /Data gagal dimuat.[\s\S]*tidak_ada/);
         assert.match(p.body, /r-avatar--text" aria-hidden="true">SD</, 'unknown icon name: initials of the title');
         assert.match(p.body, /<span class="r-list__title">Satu dua untuk iwan<\/span>/);
      } finally {
         await other.close();
      }
   });
});
