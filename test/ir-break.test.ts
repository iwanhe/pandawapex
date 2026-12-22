import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { addDeveloper } from '../src/cli/commands.ts';
import { Browser, field, setup, type Env } from './helpers.ts';

// Control break and aggregates of an interactive report (padanan APEX Actions > Control Break / Aggregate).
// Example app, page 1 region daftar (5 rows a page): 7 karyawan in 4 departemen
//   Gudang Bahan Baku 14.500.000 + 6.800.000, Keuangan 9.700.000 + 6.100.000, Produksi 8.900.000 + 11.200.000,
//   Teknologi Informasi 12.300.000; total 69.500.000.

let env: Env;
before(async () => {
   env = await setup();
   await addDeveloper(env.pool, env.ws, 'admin', 'rahasia-123');
});
after(async () => { await env?.close(); });

const url = (q = '') => `${env.base}/1${q}`;
const headings = (body: string) => [...body.matchAll(/<tr class="r-table__break"><th scope="rowgroup"[^>]*>([^<]+)<\/th>/g)].map(m => m[1]!.trim());
const aggRows = (body: string) => [...body.matchAll(/<tr class="r-table__agg">([\s\S]*?)<\/tr>/g)].map(m => m[1]!.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
const heads = (body: string) => [...body.matchAll(/<th scope="col"[^>]*>(?:<a [^>]*>)?([^<]+)/g)].map(m => m[1]);

async function user(name = 'iwan') {
   const b = new Browser(env);
   await b.login(name);
   await b.open(url('?daftar__reset=1'));
   return b;
}

describe('interactive report: control break and aggregates', () => {
   test('group by a column: headings per group, the column leaves the table, subtotals for groups that end on the page, total on the last page', async () => {
      const b = await user();
      await b.open(url('?daftar__brk=DEPARTEMEN'));
      const p1 = await b.open(url('?daftar__ag=GAJI&daftar__af=sum'));
      assert.deepEqual(headings(p1.body), ['Departemen: Gudang Bahan Baku', 'Departemen: Keuangan', 'Departemen: Produksi']);
      assert.ok(!heads(p1.body).includes('Departemen'), 'the break column is in the heading, not a column');
      assert.match(p1.body, /Kelompok: Departemen/);
      assert.match(p1.body, /<span class="r-chip">Jumlah Gaji \(Rp\)/);
      // Produksi continues on page 2: no subtotal yet, and no total before the last page
      const rows1 = aggRows(p1.body);
      assert.equal(rows1.length, 2);
      assert.match(rows1[0]!, /^Subtotal.*Jumlah 21\.300\.000$/);
      assert.match(rows1[1]!, /^Subtotal.*Jumlah 15\.800\.000$/);
      assert.doesNotMatch(p1.body, /<tfoot>/);
      const p2 = await b.open(url('?daftar__p=2'));
      assert.deepEqual(headings(p2.body), ['Departemen: Produksi', 'Departemen: Teknologi Informasi'], 'a group continued from page 1 is named again');
      const rows2 = aggRows(p2.body);
      assert.equal(rows2.length, 3);
      assert.match(rows2[0]!, /Subtotal.*Jumlah 20\.100\.000/);
      assert.match(rows2[1]!, /Subtotal.*Jumlah 12\.300\.000/);
      assert.match(rows2[2]!, /Total.*Jumlah 69\.500\.000/);
      assert.match(p2.body, /<tfoot><tr class="r-table__agg">/);
   });

   test('aggregates follow the search and filters, not just the page; count, average, min and max', async () => {
      const b = await user();
      await b.open(url('?daftar__fc=GAJI&daftar__fo=ge&daftar__fv=9000000'));
      for (const fn of ['count', 'avg', 'max']) await b.open(url(`?daftar__ag=GAJI&daftar__af=${fn}`));
      const p = await b.open(url('?daftar__ag=TGL_MASUK&daftar__af=min'));
      const total = aggRows(p.body).at(-1)!;
      // 14.5, 11.2, 9.7, 12.3 juta
      assert.match(total, /Banyaknya 4/);
      assert.match(total, /Rata-rata 11\.925\.000/);
      assert.match(total, /Maksimum 14\.500\.000/);
      assert.match(total, /Minimum 19-11-2012/, 'a date aggregate is shown as a date');
      // a second break level and no subtotal row without aggregates on that level's rows is fine; removing chips works
      const noAgg = await b.open(url('?daftar__ra=0&daftar__ra=0'));
      assert.ok(aggRows(noAgg.body).length >= 1);
   });

   test('refused commands say why; at most two break levels; a saved report keeps them', async () => {
      const b = await user();
      const bad = await b.open(url('?daftar__ag=NAMA&daftar__af=sum'));
      assert.match(bad.body, /Jumlah tidak dapat dihitung untuk kolom Nama \(bukan angka atau tanggal\)\./);
      await b.open(url('?daftar__brk=DEPARTEMEN'));
      await b.open(url('?daftar__brk=STATUS'));
      const third = await b.open(url('?daftar__brk=JABATAN'));
      assert.match(third.body, /Maksimal 2 tingkat pengelompokan\./);
      assert.match(headings(third.body)[0]!, /^Departemen: Gudang Bahan Baku · Status: Aktif$/);
      const dup = await b.open(url('?daftar__brk=DEPARTEMEN'));
      assert.match(dup.body, /Maksimal 2 tingkat|sudah dikelompokkan/);
      await b.open(url('?daftar__ag=GAJI&daftar__af=sum'));

      const page = await b.open(url());
      const saved = await b.post(`${env.base}/1/region/daftar/report`, { __csrf: field(page.body, '__csrf')!, action: 'save', name: 'Per departemen', kind: 'private' });
      assert.equal(saved.statusCode, 303, saved.body);
      const row = (await env.pool.query("select settings from rpx.saved_reports where name = 'Per departemen'")).rows[0];
      assert.deepEqual(row.settings.breaks, ['DEPARTEMEN', 'STATUS']);
      assert.deepEqual(row.settings.aggs, [{ col: 'GAJI', fn: 'sum' }]);
      // Atur ulang goes back to the saved report, groups and totals included
      await b.open(url('?daftar__rb=0'));
      const reset = await b.open(url('?daftar__reset=1'));
      assert.equal(headings(reset.body).length > 0, true);
      assert.match(headings(reset.body)[0]!, /^Departemen: /);
      // removing every break brings the column back
      await b.open(url('?daftar__rb=0'));
      const plain = await b.open(url('?daftar__rb=0'));
      assert.deepEqual(headings(plain.body), []);
      assert.ok(heads(plain.body).includes('Departemen'));
   });

   test('a group with an empty value is named (kosong); the download keeps every column, ordered by group', async () => {
      await env.pool.query(`insert into ${env.schema}.karyawan (nama, jabatan, deptno, tgl_masuk, gaji) values ('Tanpa Dept', 'Magang', null, '2026-01-05', 3000000)`);
      try {
         const b = await user();
         await b.open(url('?daftar__brk=DEPARTEMEN'));
         const p2 = await b.open(url('?daftar__p=2'));
         assert.equal(headings(p2.body).at(-1), 'Departemen: (kosong)', 'empty values come last');
         const csv = await b.open(`${env.base}/1/region/daftar/download?format=csv`);
         const lines = csv.body.trim().split(/\r?\n/);
         assert.match(lines[0]!, /Departemen/);
         const depts = lines.slice(1).map(l => l.split(/[;,]/)[3]);
         assert.deepEqual(depts.slice(0, 2).map(d => d?.replace(/"/g, '')), ['Gudang Bahan Baku', 'Gudang Bahan Baku']);
      } finally {
         await env.pool.query(`delete from ${env.schema}.karyawan where nama = 'Tanpa Dept'`);
      }
   });
});
