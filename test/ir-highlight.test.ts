import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Browser, field, setup, type Env } from './helpers.ts';

// Highlights and the summary view (group by as a table or chart) of an interactive report.
// Example app, page 1 region daftar (5 rows a page): 7 karyawan in 4 departemen
//   Gudang Bahan Baku 14.500.000 + 6.800.000, Keuangan 9.700.000 + 6.100.000, Produksi 8.900.000 + 11.200.000,
//   Teknologi Informasi 12.300.000.

let env: Env;
before(async () => { env = await setup(); });
after(async () => { await env?.close(); });

const url = (q = '') => `${env.base}/1${q}`;
const rowsOf = (body: string) => [...body.matchAll(/<tr( class="[^"]*")?>([\s\S]*?)<\/tr>/g)]
   .filter(m => !/<th scope="col"/.test(m[2]!))
   .map(m => ({ cls: m[1] ?? '', text: m[2]!.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(), raw: m[2]! }));

async function user() {
   const b = new Browser(env);
   await b.login('iwan');
   await b.open(url('?daftar__reset=1'));
   return b;
}

describe('interactive report: highlight', () => {
   test('row highlight: rows meeting the condition get the colour and a note for screen readers; the chip names it', async () => {
      const b = await user();
      const p = await b.open(url('?daftar__hc=GAJI&daftar__ho=ge&daftar__hv=10.000.000&daftar__hk=merah&daftar__hs=row&daftar__sort=NAMA&daftar__dir=asc'));
      const rows = rowsOf(p.body);
      const hot = rows.filter(r => r.cls.includes('r-hl--merah'));
      // Bambang 11,2 jt, Sri 14,5 jt, Yusuf (page 2); on page 1 (A–S by nama): Agus, Bambang, Dewi, Maria, Rina
      assert.deepEqual(hot.map(r => /Bambang|Sri|Yusuf/.exec(r.text)?.[0]), ['Bambang']);
      assert.match(hot[0]!.raw, /<span class="r-sr-only">Disorot: Gaji \(Rp\) ≥ 10\.000\.000\. <\/span>/);
      assert.ok(rows.filter(r => !r.cls.includes('r-hl')).every(r => !/Disorot/.test(r.text)));
      assert.match(p.body, /<span class="r-hl-swatch r-hl--merah" aria-hidden="true"><\/span>Sorot baris: Gaji \(Rp\) ≥ 10\.000\.000/);
      // downloads keep the developer's columns only
      const csv = await b.open(`${env.base}/1/region/daftar/download?format=csv`);
      assert.doesNotMatch(csv.body, /rpx_h/);
   });

   test('cell highlight colours one column; text conditions; first match wins; invalid ones are refused with the reason', async () => {
      const b = await user();
      await b.open(url('?daftar__hc=JABATAN&daftar__ho=contains&daftar__hv=staf&daftar__hk=kuning&daftar__hs=cell'));
      const p = await b.open(url('?daftar__hc=JABATAN&daftar__ho=contains&daftar__hv=s&daftar__hk=biru&daftar__hs=cell'));
      const cells = [...p.body.matchAll(/<td class="r-hl r-hl--(\w+)">([\s\S]*?)<\/td>/g)].map(m => [m[1], m[2]!.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()]);
      assert.ok(cells.length >= 2);
      assert.ok(cells.filter(([, t]) => /^Staf/.test(t!)).every(([c]) => c === 'kuning'), 'Staf …: the first highlight wins');
      assert.ok(cells.some(([c, t]) => c === 'biru' && /Kepala Gudang|Analis|Supervisor/.test(t!)));
      assert.match(p.body, /\(disorot: Jabatan berisi staf\)/);
      const bad = await b.open(url('?daftar__hc=GAJI&daftar__ho=gt&daftar__hv=banyak&daftar__hk=hijau'));
      assert.match(bad.body, /Nilai sorotan Gaji \(Rp\) harus angka\./);
      const noColor = await b.open(url('?daftar__hc=GAJI&daftar__ho=null&daftar__hk=ungu'));
      assert.match(noColor.body, /Pilih warna sorotan\./);
      const removed = await b.open(url('?daftar__rh=0'));
      assert.doesNotMatch(removed.body, /r-hl--kuning/);
   });
});

describe('interactive report: summary view', () => {
   test('table: one row per group in the column order, measure formatted, following the filters; rows come back after closing it', async () => {
      const b = await user();
      const p = await b.open(url('?daftar__sb=DEPARTEMEN&daftar__sf=sum&daftar__so=GAJI&daftar__sa=table'));
      assert.match(p.body, /<h3 class="r-ir-summary__title">Jumlah Gaji \(Rp\) per Departemen<\/h3>/);
      const rows = [...p.body.matchAll(/<tr><th scope="row">([^<]+)<\/th><td class="r-num">([^<]+)<\/td><\/tr>/g)].map(m => [m[1], m[2]]);
      assert.deepEqual(rows, [['Gudang Bahan Baku', '21.300.000'], ['Keuangan', '15.800.000'], ['Produksi', '20.100.000'], ['Teknologi Informasi', '12.300.000']]);
      assert.doesNotMatch(p.body, /class="r-pagination"/, 'the summary replaces the rows');
      assert.match(p.body, /Ringkasan: Jumlah Gaji \(Rp\) per Departemen, tabel/);
      const f = await b.open(url('?daftar__fc=GAJI&daftar__fo=ge&daftar__fv=10000000'));
      const rf = [...f.body.matchAll(/<tr><th scope="row">([^<]+)<\/th><td class="r-num">([^<]+)<\/td><\/tr>/g)].map(m => [m[1], m[2]]);
      assert.deepEqual(rf, [['Gudang Bahan Baku', '14.500.000'], ['Produksi', '11.200.000'], ['Teknologi Informasi', '12.300.000']]);
      const back = await b.open(url('?daftar__rs=1'));
      assert.match(back.body, /class="r-pagination"/);
      assert.doesNotMatch(back.body, /r-ir-summary/);
   });

   test('charts: bar and pie of a count, largest first, with the table view; refused combinations say why; saved with the report', async () => {
      const b = await user();
      const bar = await b.open(url('?daftar__sb=DEPARTEMEN&daftar__sf=count&daftar__so=&daftar__sa=bar'));
      assert.match(bar.body, /<h3 class="r-ir-summary__title">Banyaknya baris per Departemen<\/h3>/);
      const labels = [...bar.body.matchAll(/<span class="r-chart-bars__label">([^<]+)<\/span>/g)].map(m => m[1]);
      assert.equal(labels.length, 4);
      assert.equal(labels.at(-1), 'Teknologi Informasi', 'the group with one row comes last');
      assert.match(bar.body, /<summary>Tampilkan sebagai tabel<\/summary>/);
      const pie = await b.open(url('?daftar__sb=STATUS&daftar__sf=avg&daftar__so=GAJI&daftar__sa=pie'));
      assert.match(pie.body, /class="r-chart-pie__donut" viewBox="0 0 120 120" role="img" aria-label="Daftar karyawan: Rata-rata Gaji \(Rp\) per Status/);
      const txt = await b.open(url('?daftar__sb=DEPARTEMEN&daftar__sf=sum&daftar__so=NAMA&daftar__sa=bar'));
      assert.match(txt.body, /Jumlah tidak dapat dihitung untuk kolom Nama \(bukan angka atau tanggal\)\./);
      const date = await b.open(url('?daftar__sb=DEPARTEMEN&daftar__sf=min&daftar__so=TGL_MASUK&daftar__sa=bar'));
      assert.match(date.body, /Grafik membutuhkan angka; minimum Tanggal masuk hanya bisa ditampilkan sebagai tabel\./);
      const noOf = await b.open(url('?daftar__sb=DEPARTEMEN&daftar__sf=sum&daftar__so=&daftar__sa=table'));
      assert.match(noOf.body, /Pilih kolom yang dihitung untuk jumlah\./);

      // still on the pie: save it as a private report with a highlight, reopen after a reset
      await b.open(url('?daftar__hc=GAJI&daftar__ho=ge&daftar__hv=10000000&daftar__hk=hijau&daftar__hs=row'));
      const page = await b.open(url());
      const saved = await b.post(`${env.base}/1/region/daftar/report`, { __csrf: field(page.body, '__csrf')!, action: 'save', name: 'Ringkasan status', kind: 'private' });
      assert.equal(saved.statusCode, 303, saved.body);
      const row = (await env.pool.query("select settings from rpx.saved_reports where name = 'Ringkasan status'")).rows[0];
      assert.deepEqual(row.settings.summary, { by: 'STATUS', fn: 'avg', of: 'GAJI', as: 'pie' });
      assert.equal(row.settings.highlights[0].color, 'hijau');
      await b.open(url('?daftar__rs=1'));
      const reset = await b.open(url('?daftar__reset=1'));
      assert.match(reset.body, /r-chart-pie__donut/);
   });
});
