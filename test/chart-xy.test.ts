import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseSpec } from '../src/spec/import.ts';
import { exportSpec } from '../src/spec/export.ts';
import { niceTicks, xyFigure } from '../src/engine/chart.ts';
import { Browser, setup, type Env } from './helpers.ts';

// Paket C: line, area and stacked bar charts. source.sql returns the label, then one column per series.
// Example: emp page 12 (Grafik karyawan).
const EMP = readFileSync(new URL('../examples/emp/app.yaml', import.meta.url), 'utf8');
const fmt = (n: number) => String(n);
const region = (body: string, id: string) => {
   const at = body.indexOf(`id="${id}"`);
   assert.ok(at >= 0, `region ${id}`);
   const end = body.indexOf('</section>', at);
   return body.slice(at, end);
};

describe('drawing (no database)', () => {
   test('ticks are clean numbers about four steps apart, through zero', () => {
      assert.deepEqual(niceTicks(0, 7), [0, 2, 4, 6, 8]);
      assert.deepEqual(niceTicks(0, 87_400_000), [0, 25_000_000, 50_000_000, 75_000_000, 100_000_000]);
      assert.deepEqual(niceTicks(-3, 9), [-5, 0, 5, 10]);
      assert.deepEqual(niceTicks(0, 0), [0, 0.25, 0.5, 0.75, 1]);
      assert.deepEqual(niceTicks(0, 2, true), [0, 1, 2], 'whole numbers: no 0.5');
   });

   test('a missing value breaks the line; below zero the axis follows; text is escaped', () => {
      const out = String(xyFigure('line', ['A', '<b>B</b>', 'C', 'D'], [{ name: 'S<1>', values: [2, -3, null, 5] }], fmt, 'Uji', null));
      const line = out.match(/class="r-chart-line" d="([^"]+)"/)![1];
      assert.equal(line.split('M').length - 1, 2, 'two runs around the gap');
      assert.match(out, /<span>-4<\/span>/, 'the axis reaches below zero');
      assert.match(out, /class="r-chart-axis"/);
      assert.doesNotMatch(out, /<b>B<\/b>/);
      assert.match(out, /&lt;b&gt;B&lt;\/b&gt;/);
      assert.match(out, /<td class="r-num">-<\/td>/, 'the gap is a dash in the table');
      assert.doesNotMatch(out, /r-chart-keys/, 'one series: no legend');
   });

   test('stacked parts: one per positive value, a gap between parts, a total column; negative parts count as zero', () => {
      const out = String(xyFigure('stacked_bar', ['X', 'Y'], [
         { name: 'P', values: [3, 0] }, { name: 'Q', values: [2, -1] }, { name: 'R', values: [1, 4] },
      ], fmt, 'Uji', 'Orang'));
      assert.equal(out.match(/class="r-chart-col /g)!.length, 4);
      assert.match(out, /<th scope="col" class="r-num">Total<\/th>/);
      assert.match(out, /<p class="r-chart-xy__unit">Orang<\/p>/);
      assert.match(out, /<rect class="r-chart-s1" width="10" height="10" rx="2"\/>/, 'a square key per series');
      assert.match(out, /<title>Y: P 0, Q -1, R 4<\/title>/, 'the hover lists every series, the real numbers');
   });

   test('many points: no dot on every point, about eight labels, thinner columns', () => {
      const labels = Array.from({ length: 30 }, (_, i) => `H${i + 1}`);
      const line = String(xyFigure('line', labels, [{ name: 'S', values: labels.map((_, i) => i) }], fmt, 'Uji', null));
      assert.equal(line.match(/class="r-chart-dot"/g)!.length, 1, 'only the last point');
      assert.equal((line.match(/<span class="r-chart-xy__tick( r-chart-xy__tick--odd)?">H/g) ?? []).length, 8);
      const bars = String(xyFigure('stacked_bar', labels, [{ name: 'S', values: labels.map(() => 1) }], fmt, 'Uji', null));
      assert.match(bars, /r-chart-col r-chart-col--thin/);
   });
});

describe('spec', () => {
   const swap = (a: string, b: string) => { assert.ok(EMP.includes(a), a); return EMP.replace(a, b); };
   test('series belong to line, area and stacked bar; a column twice is refused; at most eight', () => {
      assert.throws(() => parseSpec(swap('type: stacked_bar', 'type: bar')), /region masuk_per_departemen: chart.series is for line, area and stacked_bar/);
      assert.throws(() => parseSpec(swap('{ column: tengah, label: 2018 sampai 2020 }', '{ column: lama, label: 2018 sampai 2020 }')), /chart.series: column lama twice/);
      const nine = Array.from({ length: 9 }, (_, i) => `            - { column: c${i}, label: C${i} }`).join('\n');
      assert.throws(() => parseSpec(swap(`            - { column: lama, label: Sebelum 2018 }
            - { column: tengah, label: 2018 sampai 2020 }
            - { column: baru, label: 2021 ke atas }`, nine)), /series/);
   });
});

describe('emp page 12 (Grafik karyawan)', () => {
   let env: Env;
   let body: string;
   before(async () => {
      env = await setup();
      const b = new Browser(env);
      await b.login('tamu');
      const r = await b.open(`${env.base}/12`);
      assert.equal(r.statusCode, 200, r.body.slice(0, 400));
      body = r.body;
   });
   after(async () => { await env?.close(); });

   test('the line chart: two series in palette order, a legend, a dot per year, a summary for screen readers', () => {
      const r = region(body, 'masuk_per_tahun');
      assert.match(r, /<g class="r-chart-s1">[\s\S]*?<g class="r-chart-s2">/);
      assert.match(r, /<ul class="r-chart-keys">[\s\S]*Masuk tahun itu[\s\S]*Total sampai tahun itu/);
      assert.equal(r.match(/class="r-chart-dot"/g)!.length, 24, '12 years × 2 series');
      assert.match(r, /role="img" aria-label="Grafik garis Karyawan masuk per tahun: 2 seri \(Masuk tahun itu, Total sampai tahun itu\), 12 titik dari 2012 sampai 2023\./);
      assert.match(r, /<title>2019: Masuk tahun itu 1, Total sampai tahun itu 4<\/title>/);
      assert.match(r, /<p class="r-chart-xy__unit">Orang<\/p>/);
      assert.match(r, /<th scope="row">2023<\/th><td class="r-num">1<\/td><td class="r-num">7<\/td>/);
   });

   test('the area chart: one series, a wash under the line, no legend, compact ticks for big numbers', () => {
      const r = region(body, 'gaji_kumulatif');
      assert.match(r, /class="r-chart-area"/);
      assert.doesNotMatch(r, /r-chart-keys/);
      assert.match(r, /<span>80\sjt<\/span>/);
      assert.match(r, /<th scope="row">2023<\/th><td class="r-num">69\.500\.000<\/td>/);
   });

   test('the stacked bar: a column part per non-zero count, a total in the table', () => {
      const r = region(body, 'masuk_per_departemen');
      // Gudang 1·1·0, Keuangan 0·1·1, Produksi 1·1·0, TI 0·0·1
      assert.equal((r.match(/class="r-chart-col r-chart-s\d"/g) ?? []).length, 7);
      assert.match(r, /<th scope="col" class="r-num">Total<\/th>/);
      assert.match(r, /<th scope="row">Keuangan<\/th><td class="r-num">0<\/td><td class="r-num">1<\/td><td class="r-num">1<\/td><td class="r-num">2<\/td>/);
      assert.match(r, /Grafik batang bertumpuk Karyawan aktif per departemen menurut tahun masuk: 3 seri \(Sebelum 2018, 2018 sampai 2020, 2021 ke atas\), 4 titik/);
      assert.deepEqual([...r.matchAll(/<div class="r-chart-xy__y"[^>]*>(.*?)<\/div>/g)][0][1].match(/<span>[^<]*<\/span>/g), ['<span>0</span>', '<span>1</span>', '<span>2</span>'], 'whole numbers only');
   });

   test('in English: series names and the summary are translated', async () => {
      const b = new Browser(env);
      await b.login('tamu');
      b.headers['accept-language'] = 'en';
      const r = await b.open(`${env.base}/12`);
      assert.match(r.body, /Line chart Employees hired per year: 2 series \(Hired that year, Total up to that year\), 12 points from 2012 to 2023\./);
      assert.match(r.body, /<span>Before 2018<\/span>/);
   });

   test('the export keeps the series', async () => {
      const spec = await exportSpec(env.pool, env.ws, 'emp');
      const ch = spec.pages.find(p => p.page === 12)!.regions!.find(r => r.static_id === 'masuk_per_departemen')!.chart!;
      assert.deepEqual(ch, { type: 'stacked_bar', format: 'integer', value_label: 'Orang', series: [
         { column: 'lama', label: 'Sebelum 2018' }, { column: 'tengah', label: '2018 sampai 2020' }, { column: 'baru', label: '2021 ke atas' }] });
   });
});

describe('mistakes in the query show in the region, not as a broken page', () => {
   let env: Env;
   before(async () => {
      env = await setup(EMP
         .replace('- { column: masuk, label: Masuk tahun itu }', '- { column: masuk_x, label: Masuk tahun itu }')
         .replace(`          series:
            - { column: gaji, label: Total gaji }
`, '')
         .replace(`            select t.tahun::text as tahun
                 , (select coalesce(sum(x.gaji), 0)`, `            select t.tahun::text as tahun, 1 a, 2 b, 3 c, 4 d, 5 e, 6 f, 7 g, 8 h
                 , (select coalesce(sum(x.gaji), 0)`));
   });
   after(async () => { await env?.close(); });

   test('a series column the query lacks; more than eight value columns', async () => {
      const b = new Browser(env);
      await b.login('tamu');
      const r = await b.open(`${env.base}/12`);
      assert.equal(r.statusCode, 200);
      assert.match(region(r.body, 'masuk_per_tahun'), /kolom seri masuk_x tidak ada di query/);
      assert.match(region(r.body, 'gaji_kumulatif'), /paling banyak 8 seri/);
   });
});
