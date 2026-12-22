import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSpec, SpecError } from '../src/spec/import.ts';
import { facetCondition, facetedSql, type FacetDef } from '../src/engine/facet-sql.ts';
import { Browser, setup, type Env } from './helpers.ts';

// Faceted search: example app page 8 "Cari karyawan" (facets saring -> interactive report hasil_cari).
// 7 karyawan: Gudang Bahan Baku 2 (Sri 14,5 jt 2015, Agus 6,8 jt 2019), Produksi 2 (Dewi 8,9 jt 2018, Bambang 11,2 jt 2012),
// Keuangan 2 (Rina 9,7 jt 2020, Maria 6,1 jt 2023), Teknologi Informasi 1 (Yusuf 12,3 jt 2021); all Aktif.

let env: Env;
before(async () => { env = await setup(); });
after(async () => { await env?.close(); });

const url = (q = '') => `${env.base}/8${q}`;
const names = (body: string) => {
   const region = body.slice(body.indexOf('id="hasil_cari"'));
   return [...region.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map(m => m[1]!)
      .filter(r => !/<th scope="col"/.test(r))
      .map(r => [...r.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(c => c[1]!.replace(/<[^>]+>/g, '').trim())[1]!);
};
/** value -> count of one facet, as shown */
const counts = (body: string, facet: string) => Object.fromEntries([...body.matchAll(
   new RegExp(`<input type="(?:checkbox|radio)" id="[^"]+" name="saring__${facet}" value="([^"]*)"[^>]*>\\s*<span class="r-facet__text">([^<]*)</span>\\s*<span class="r-facet__count">([\\d.]+)`, 'g'))]
   .map(m => [m[2], Number(m[3]!.replace(/\./g, ''))]));
const total = (body: string) => Number(/<p class="r-facets__total" data-facets-status>([\d.]+) hasil<\/p>/.exec(body)?.[1]);

async function user() {
   const b = new Browser(env);
   await b.login('iwan');
   await b.open(url('?saring__clear=*'));
   return b;
}

describe('faceted search: spec', () => {
   const base = (regions: string) => `app: x\nname: X\nparsing_schema: s\npages:\n  - page: 1\n    name: A\n    regions:\n${regions}`;
   const report = `      - static_id: r\n        type: classic_report\n        source: { sql: "select 1 as a" }\n`;
   const fs = (facets: string, extra = '') => `      - static_id: f\n        type: faceted_search\n        filtered_region: r\n${extra}        facets:\n${facets}`;
   const problems = (text: string) => { try { parseSpec(text); return []; } catch (e) { return (e as SpecError).problems ?? [String(e)]; } };

   test('a faceted search is accepted with each facet type', () => {
      assert.deepEqual(problems(base(report + fs(
         '          - { name: P1_A, type: checkbox, column: A }\n'
         + '          - { name: P1_B, type: radio, column: A, order: count, max_values: 5 }\n'
         + '          - { name: P1_C, type: range, column: A, ranges: [{ label: kecil, to: "10" }, { label: besar, from: "10" }] }\n'
         + '          - { name: P1_D, type: range, column: A, data_type: date, manual: true }\n'
         + '          - { name: P1_E, type: search, columns: [A] }\n'))), []);
   });

   test('mistakes are refused with where they are', () => {
      const p = problems(base(report
         + `      - static_id: s\n        type: static\n        facets: [{ name: P1_Z, type: search, columns: [A] }]\n`
         + fs('          - { name: P1_A, type: checkbox }\n'
            + '          - { name: P2_B, type: search, columns: [A] }\n'
            + '          - { name: P1_C, type: range, column: A, ranges: [{ label: x, from: "10", to: "5" }, { label: y, from: "abc" }, { label: z }] }\n'
            + '          - { name: P1_D, type: search, column: A }\n'
            + '          - { name: P1_E, type: radio, column: "a b" }\n'
            + '          - { name: P1_A, type: radio, column: A, ranges: [{ label: q, to: "1" }] }\n'
            + '          - { name: P1_F, type: range, column: A, manual: false }\n'
            + '          - { name: P1_G, type: checkbox, column: A, lov: NONE }\n')
         + `      - static_id: g\n        type: faceted_search\n        filtered_region: nothing\n        facets: [{ name: P1_H, type: search, columns: [A] }]\n`
         + `      - static_id: h\n        type: faceted_search\n        filtered_region: r\n        facets: [{ name: P1_I, type: search, columns: [A] }]\n`));
      const want = [
         'region s: filtered_region and facets only apply to faceted_search',
         'facet P1_A: a checkbox facet needs column',
         'facet P2_B: facets are named like page items: P1_...',
         'range "x": from must be below to', 'range "y": abc is not a number', 'range "z" needs from, to, or both',
         'facet P1_D: a search facet needs columns', 'facet P1_D: a search facet names columns, not column',
         'column "a b" must be a plain column name',
         'facet P1_A: name is used twice', 'ranges, manual and data_type only apply to a range facet',
         'facet P1_F: a range facet needs ranges, manual input, or both',
         'shared lov "NONE" is not defined',
         'filtered_region "nothing" is not a region on this page',
      ];
      for (const w of want) assert.ok(p.some(x => x.includes(w)), `expected "${w}" in:\n${p.join('\n')}`);
      assert.ok(p.some(x => x.includes('region "r" is already filtered by f')), p.join('\n'));
      const target = problems(base(`      - static_id: r\n        type: form\n        source: { table: t }\n        items: [{ name: P1_ID, type: hidden, source: { column: id, pk: true } }]\n`
         + fs('          - { name: P1_A, type: search, columns: [A] }\n')));
      assert.ok(target.some(x => x.includes('must be a region that reads source.sql')), target.join('\n'));
      const facetItemName = problems(base(report.replace('source:', 'items: [{ name: P1_A, type: text }]\n        source:') + fs('          - { name: P1_A, type: search, columns: [A] }\n')));
      assert.ok(facetItemName.some(x => x.includes('name is used twice')), facetItemName.join('\n'));
   });

   test('conditions name the facet as a bind and are true while it is empty', () => {
      const f = (o: Partial<FacetDef>): FacetDef => ({
         name: 'P1_X', label: 'X', type: 'checkbox', column: 'Dept', columns: [], dataType: 'number', ranges: [], manual: true,
         lov: null, order: 'label', maxValues: 10, format: null, help: null, ...o });
      assert.equal(facetCondition(f({})), `(:P1_X is null or rpx_f."dept"::text = any(string_to_array(:P1_X, ':')))`);
      assert.match(facetCondition(f({ type: 'search', column: null, columns: ['NAMA', 'JABATAN'] })), /strpos\(lower\(concat_ws\(' ', rpx_f\."nama"::text, rpx_f\."jabatan"::text\)\), lower\(:P1_X\)\) > 0/);
      assert.match(facetCondition(f({ type: 'range', dataType: 'date' })), /::date/);
      const sql = facetedSql('select 1 as a;  ', [f({}), f({ name: 'P1_Y', type: 'radio' })], 'P1_X');
      assert.doesNotMatch(sql, /P1_X/);
      assert.match(sql, /^select \* from \(\nselect 1 as a\n\) rpx_f\nwhere \(:P1_Y is null/);
   });
});

describe('faceted search: page', () => {
   test('starts with every row; each value shows how many rows it leaves', async () => {
      const b = await user();
      const p = await b.open(url());
      assert.equal(p.statusCode, 200);
      assert.equal(total(p.body), 7);
      assert.equal(names(p.body).length, 7);
      assert.deepEqual(counts(p.body, 'P8_DEPARTEMEN'), { 'Gudang Bahan Baku': 2, Keuangan: 2, Produksi: 2, 'Teknologi Informasi': 1 });
      assert.deepEqual(counts(p.body, 'P8_STATUS'), { Aktif: 7 });
      assert.deepEqual(counts(p.body, 'P8_GAJI'), { 'Di bawah 7 juta': 2, '7–10 juta': 2, '10 juta ke atas': 3 });
      assert.deepEqual(counts(p.body, 'P8_MASUK'), { 'Sebelum 2016': 2, '2016–2020': 3, '2021 dan sesudahnya': 2 });
      assert.match(p.body, /<form id="fs-saring" method="get" action="[^"]+\/8#saring" data-facets="saring" data-facets-target="hasil_cari"><\/form>/);
      assert.match(p.body, /<fieldset class="r-facet" id="fs-saring-p8_departemen">\s*<legend class="r-facet__label">Departemen<\/legend>/);
      assert.doesNotMatch(p.body, /Hapus semua/);
   });

   test('checkbox values combine with OR, facets with AND; counts of a facet ignore its own value', async () => {
      const b = await user();
      const p = await b.open(url('?saring__go=1&saring__P8_DEPARTEMEN=Keuangan&saring__P8_DEPARTEMEN=Produksi'));
      assert.equal(p.statusCode, 200);
      const raw = await b.get(url('?saring__go=1&saring__P8_DEPARTEMEN=Keuangan'));
      assert.equal(raw.statusCode, 303, 'the command is applied once and the address bar is clean');
      assert.match(String(raw.headers.location), /\/8$/);
      await b.open(url('?saring__go=1&saring__P8_DEPARTEMEN=Keuangan&saring__P8_DEPARTEMEN=Produksi'));
      assert.deepEqual(names(p.body).sort(), ['Bambang Sutrisno', 'Dewi Lestari', 'Maria Ulfa', 'Rina Kartikasari']);
      assert.equal(total(p.body), 4);
      // the departemen counts still show the other departments (to add them), the salary counts follow the choice
      assert.deepEqual(counts(p.body, 'P8_DEPARTEMEN'), { 'Gudang Bahan Baku': 2, Keuangan: 2, Produksi: 2, 'Teknologi Informasi': 1 });
      assert.deepEqual(counts(p.body, 'P8_GAJI'), { 'Di bawah 7 juta': 1, '7–10 juta': 2, '10 juta ke atas': 1 });
      assert.match(p.body, /value="Keuangan" form="fs-saring" checked/);
      const both = await b.open(url('?saring__go=1&saring__P8_DEPARTEMEN=Keuangan&saring__P8_DEPARTEMEN=Produksi&saring__P8_GAJI=7000000|10000000'));
      assert.deepEqual(names(both.body).sort(), ['Dewi Lestari', 'Rina Kartikasari']);
      // with 7–10 juta only Keuangan (Rina) and Produksi (Dewi) have rows; the others are not offered
      assert.deepEqual(counts(both.body, 'P8_DEPARTEMEN'), { Keuangan: 1, Produksi: 1 });
      assert.match(both.body, /Hapus semua/);
   });

   test('a facet value is session state under its name: the page remembers it; clear one, clear all, clear cache', async () => {
      const b = await user();
      await b.open(url('?saring__go=1&saring__P8_STATUS=Aktif&saring__P8_CARI=staf'));
      const again = await b.open(url());
      assert.deepEqual(names(again.body).sort(), ['Agus Prasetyo', 'Maria Ulfa']);
      assert.match(again.body, /name="saring__P8_CARI" form="fs-saring" value="staf"/);
      const one = await b.open(url('?saring__clear=P8_CARI'));
      assert.equal(names(one.body).length, 7);
      assert.match(one.body, /value="Aktif" form="fs-saring" checked/);
      const all = await b.open(url('?saring__clear=*'));
      assert.doesNotMatch(all.body, /form="fs-saring" checked/);
      await b.open(url('?saring__go=1&saring__P8_CARI=yusuf'));
      const cleared = await b.open(url('?clear=8'));
      assert.equal(names(cleared.body).length, 7, 'clear=8 clears the facets like the page items');
   });

   test('typed ranges: numbers and dates as they are read, both ends included; mistakes keep the old value and say why', async () => {
      const b = await user();
      const p = await b.open(url('?saring__go=1&saring__P8_GAJI__from=8.900.000&saring__P8_GAJI__to=11.200.000'));
      assert.deepEqual(names(p.body).sort(), ['Bambang Sutrisno', 'Dewi Lestari', 'Rina Kartikasari']);
      assert.match(p.body, /id="fs-saring-p8_gaji-from"[^>]*value="8.900.000"/);
      const d = await b.open(url('?saring__go=1&saring__P8_MASUK__from=01-01-2019&saring__P8_MASUK__to=03-02-2020'));
      assert.deepEqual(names(d.body).sort(), ['Agus Prasetyo', 'Rina Kartikasari']);
      const bad = await b.open(url('?saring__go=1&saring__P8_MASUK__from=31-02-2020'));
      assert.match(bad.body, /Tanggal masuk: 31-02-2020 bukan tanggal \(HH-BB-TTTT\)\./);
      assert.deepEqual(names(bad.body).sort(), ['Agus Prasetyo', 'Rina Kartikasari'], 'the previous value stays');
      const reversed = await b.open(url('?saring__go=1&saring__P8_GAJI__from=10000000&saring__P8_GAJI__to=1'));
      assert.match(reversed.body, /Gaji \(Rp\): nilai &quot;dari&quot; lebih besar dari &quot;sampai&quot;\./);
      const notChoice = await b.open(url('?saring__go=1&saring__P8_GAJI=1|2'));
      assert.equal(names(notChoice.body).length, 7, 'a fixed range must be one of the ranges');
   });

   test('values are binds: quotes and SQL in a search are only text; the report keeps its own search, sort and paging', async () => {
      const b = await user();
      const p = await b.open(url(`?saring__go=1&saring__P8_CARI=${encodeURIComponent("x' or '1'='1")}`));
      assert.equal(p.statusCode, 200);
      assert.equal(total(p.body), 0);
      assert.match(p.body, /Tidak ada|tidak ada/);
      await b.open(url('?saring__clear=*'));
      await b.open(url('?saring__go=1&saring__P8_DEPARTEMEN=Keuangan&saring__P8_DEPARTEMEN=Produksi&saring__P8_DEPARTEMEN=Gudang%20Bahan%20Baku'));
      const sorted = await b.open(url('?hasil_cari__sort=GAJI&hasil_cari__dir=desc'));
      assert.deepEqual(names(sorted.body), ['Sri Wahyuni', 'Bambang Sutrisno', 'Rina Kartikasari', 'Dewi Lestari', 'Agus Prasetyo', 'Maria Ulfa']);
      const searched = await b.open(url('?hasil_cari__q=dewi'));
      assert.deepEqual(names(searched.body), ['Dewi Lestari']);
      const csv = await b.open(`${env.base}/8/region/hasil_cari/download?format=csv`);
      assert.match(csv.body, /Dewi Lestari/);
      assert.doesNotMatch(csv.body, /Yusuf/, 'downloads follow the facets too');
   });
});

describe('faceted search: other regions and options', () => {
   let env2: Env;
   before(async () => {
      const { readFileSync } = await import('node:fs');
      const emp = readFileSync(new URL('../examples/emp/app.yaml', import.meta.url), 'utf8');
      // page 19: a classic report filtered by department number shown with the shared LOV, most rows first, 2 at once
      env2 = await setup(`${emp}
  - page: 19
    name: Per departemen
    regions:
      - static_id: fs
        type: faceted_search
        filtered_region: daftar19
        col_span: 4
        facets:
          - { name: P19_DEPT, label: Departemen, type: checkbox, column: deptno, lov: DEPARTEMEN, order: count, max_values: 2 }
      - static_id: daftar19
        type: classic_report
        col_span: 8
        new_row: false
        page_size: 20
        source: { sql: "select nama, deptno from karyawan order by nama;" }
`);
   });
   after(async () => { await env2?.close(); });

   test('display values from the LOV, ordered by count, extra values behind "Tampilkan N lainnya"; a classic report follows', async () => {
      const b = new Browser(env2);
      await b.login('iwan');
      const p = await b.open(`${env2.base}/19`);
      assert.equal(p.statusCode, 200, p.body.slice(0, 500));
      const shown = [...p.body.matchAll(/name="fs__P19_DEPT" value="(\d+)"[^>]*>\s*<span class="r-facet__text">([^<]+)<\/span>\s*<span class="r-facet__count">(\d+)/g)].map(m => [m[2], Number(m[3])]);
      assert.equal(shown.length, 4);
      assert.deepEqual(shown.map(x => x[1]), [2, 2, 2, 1], 'most rows first');
      assert.ok(shown.every(x => !/^\d+$/.test(String(x[0]))), 'names from the LOV, not numbers');
      assert.match(p.body, /<summary>Tampilkan 2 lainnya<\/summary>/);
      const keu = /name="fs__P19_DEPT" value="(\d+)"[^>]*>\s*<span class="r-facet__text">Keuangan</.exec(p.body)![1];
      const f = await b.open(`${env2.base}/19?fs__go=1&fs__P19_DEPT=${keu}`);
      const rows = [...f.body.slice(f.body.indexOf('id="daftar19"')).matchAll(/<tr><td>([^<]+)<\/td>/g)].map(m => m[1]);
      assert.deepEqual(rows, ['Maria Ulfa', 'Rina Kartikasari']);
      assert.match(f.body, /<p class="r-facets__total" data-facets-status>2 hasil<\/p>/);
   });
});
