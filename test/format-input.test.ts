import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSpec, SpecError } from '../src/spec/import.ts';
import { numberFromId, numberToId } from '../src/engine/items.ts';
import { Browser, field, formFields, links, setup, type Env } from './helpers.ts';

// Setelah checkpoint 4: number and date fields with a format are typed the way they are read (id-ID):
// "7.250.000", "1.234,5", "13-12-2026". The server normalizes them before the checks and the save;
// a field without a format keeps the plain behaviour (dot for decimals, the browser's date picker).

const problems = (text: string) => {
   try { parseSpec(text); } catch (e) { if (e instanceof SpecError) return e.problems.join('\n'); throw e; }
   return '';
};
const spec = (item: string) => `
app: fmt
name: Uji format
parsing_schema: demo_app
pages:
  - page: 1
    name: Satu
    regions:
      - static_id: f
        type: static
        source: { html: "" }
        items:
          - ${item}
`;

describe('format on entry fields: spec rule', () => {
   const ok = [
      '{ name: P1_A, type: number, format: integer }',
      '{ name: P1_A, type: number, format: number }',
      '{ name: P1_A, type: date, format: date }',
      '{ name: P1_A, type: datetime, format: datetime }',
      '{ name: P1_A, type: display_only, format: date }',
   ];
   for (const it of ok) test(`valid: ${it}`, () => assert.equal(problems(spec(it)), ''));
   const bad = [
      '{ name: P1_A, type: number, format: date }',
      '{ name: P1_A, type: date, format: number }',
      '{ name: P1_A, type: text, format: integer }',
      '{ name: P1_A, type: datetime, format: date }',
   ];
   for (const it of bad) test(`rejected: ${it}`, () => assert.match(problems(spec(it)), /format \w+ does not apply to a \w+ item/));
});

describe('id-ID numbers', () => {
   test('read: the point groups thousands only in groups of three, the comma is the decimal mark', () => {
      const cases: [string, string][] = [
         ['7.250.000', '7250000'], ['1.234,5', '1234.5'], ['1234,5', '1234.5'], ['-7.250', '-7250'], [' 12 500 ', '12500'],
         ['12.5', '12.5'], ['7250000', '7250000'], ['1.23.4', '1.23.4'], ['abc', 'abc'],
      ];
      for (const [typed, stored] of cases) assert.equal(numberFromId(typed), stored, typed);
   });
   test('shown: digit by digit, no rounding of long fractions', () => {
      const cases: [string, string][] = [
         ['7250000', '7.250.000'], ['1234.5', '1.234,5'], ['-7250', '-7.250'], ['0.125', '0,125'], ['123', '123'],
         ['12345678901234567890.123456789', '12.345.678.901.234.567.890,123456789'], ['n/a', 'n/a'],
      ];
      for (const [stored, shown] of cases) assert.equal(numberToId(stored), shown, stored);
   });
});

describe('formatted fields on the employee form (emp page 2)', () => {
   let env: Env;
   before(async () => { env = await setup(); });
   after(async () => { await env?.close(); });

   async function openRow(b: Browser, name: string) {
      const list = await b.open(`${env.base}/1`);
      const id = (await env.pool.query(`select empno from ${env.schema}.karyawan where nama = $1`, [name])).rows[0].empno;
      const form = await b.open(links(list.body).find(l => l.includes(`P2_EMPNO=${id}&`))!);
      return { id, body: form.body, fields: formFields(form.body) };
   }
   const row = async (id: number) => (await env.pool.query(`select gaji::text, tgl_masuk::text from ${env.schema}.karyawan where empno = $1`, [id])).rows[0];

   test('the stored values are shown as read: 8.500.000 and 13-12-2026, in text boxes the client script tidies', async () => {
      const b = new Browser(env);
      await b.login();
      const r = await openRow(b, 'Rina Kartikasari');
      const db = await row(r.id);
      assert.equal(r.fields.P2_GAJI, numberToId(db.gaji.replace(/\.0+$/, '')));
      assert.match(r.fields.P2_GAJI, /^\d{1,3}(\.\d{3})+$/);
      const [y, m, d] = db.tgl_masuk.split('-');
      assert.equal(r.fields.P2_TGL_MASUK, `${d}-${m}-${y}`);
      assert.match(r.body, /<input class="r-input r-num" type="text" inputmode="decimal" autocomplete="off" data-format="integer" id="P2_GAJI"/);
      assert.match(r.body, /<input class="r-input" type="text" inputmode="numeric" autocomplete="off" data-format="date" id="P2_TGL_MASUK"[^>]*placeholder="HH-BB-TTTT"/);
   });

   test('saving the form unchanged keeps the values; typed id-ID values are stored normalized', async () => {
      const b = new Browser(env);
      await b.login();
      const r = await openRow(b, 'Dewi Lestari');
      const before_ = await row(r.id);
      assert.equal((await b.post(`${env.base}/2`, { ...r.fields, REQUEST: 'SIMPAN' })).statusCode, 303);
      assert.deepEqual(await row(r.id), before_, 'a round trip changes nothing');
      const again = await openRow(b, 'Dewi Lestari');
      const res = await b.post(`${env.base}/2`, { ...again.fields, P2_GAJI: '7.250.000', P2_TGL_MASUK: '3/2/2025', REQUEST: 'SIMPAN' });
      assert.equal(res.statusCode, 303, res.body);
      assert.deepEqual(await row(r.id), { gaji: '7250000.00', tgl_masuk: '2025-02-03' });
      // the plain shapes still work (a pasted value, a browser without the script)
      const third = await openRow(b, 'Dewi Lestari');
      assert.equal((await b.post(`${env.base}/2`, { ...third.fields, P2_GAJI: '7300000', P2_TGL_MASUK: '2025-02-04', REQUEST: 'SIMPAN' })).statusCode, 303);
      assert.deepEqual(await row(r.id), { gaji: '7300000.00', tgl_masuk: '2025-02-04' });
   });

   test('wrong entries get a message in the same shape and are shown back as typed', async () => {
      const b = new Browser(env);
      await b.login();
      const r = await openRow(b, 'Dewi Lestari');
      const before_ = await row(r.id);
      const cases: [Record<string, string>, RegExp][] = [
         [{ P2_GAJI: '1.234,5' }, /Gaji per bulan \(Rp\) harus bilangan bulat, tanpa desimal\./],
         [{ P2_GAJI: '7,250,000' }, /Gaji per bulan \(Rp\) harus berupa angka, mis\. 7\.250\.000\./],
         [{ P2_TGL_MASUK: '31-02-2025' }, /Tanggal masuk harus berupa tanggal yang valid \(HH-BB-TTTT\)\./],
         [{ P2_TGL_MASUK: 'besok' }, /Tanggal masuk harus berupa tanggal yang valid \(HH-BB-TTTT\)\./],
      ];
      for (const [change, re] of cases) {
         const form = await openRow(b, 'Dewi Lestari');   // a posted form is spent: open it again for each try
         const res = await b.post(`${env.base}/2`, { ...form.fields, ...change, REQUEST: 'SIMPAN' });
         assert.equal(res.statusCode, 422, JSON.stringify(change));
         assert.match(res.body, re);
         const [name, typed] = Object.entries(change)[0];
         assert.equal(field(res.body, name), typed, 'the wrong entry stays in the box');
      }
      assert.deepEqual(await row(r.id), before_);
   });
});

describe('formatted number columns in the grid (emp page 6, GAJI format number)', () => {
   let env: Env;
   before(async () => { env = await setup(); });
   after(async () => { await env?.close(); });

   test('the editor value and the save accept id-ID: "7.250.000,5" is stored as 7250000.5', async () => {
      const b = new Browser(env);
      await b.login();
      const p = await b.open(`${env.base}/6`);
      const meta = JSON.parse(/<script type="application\/json" data-grid-meta>([^<]*)<\/script>/.exec(p.body)![1]);
      assert.equal(meta.columns.find((c: { name: string }) => c.name === 'GAJI').format, 'number');
      const r = await env.app.inject({
         method: 'POST', url: `${env.base}/6/region/grid_karyawan/grid`,
         payload: { __csrf: field(p.body, '__csrf'), changes: [
            { id: 'n1', op: 'insert', values: { NAMA: 'Format Grid', TGL_MASUK: '2026-12-01', GAJI: '7.250.000,5' } },
            { id: 'n2', op: 'insert', values: { NAMA: 'Format Grid 2', TGL_MASUK: '2026-12-01', GAJI: '12.5' } },
         ] },
         headers: { cookie: [...b.cookies].map(([k, v]) => `${k}=${v}`).join('; '), 'content-type': 'application/json' },
      });
      assert.equal(r.statusCode, 200, r.body);
      const rows = (await env.pool.query(`select nama, gaji::text from ${env.schema}.karyawan where nama like 'Format Grid%' order by nama`)).rows;
      assert.deepEqual(rows, [{ nama: 'Format Grid', gaji: '7250000.50' }, { nama: 'Format Grid 2', gaji: '12.50' }]);
   });
});
