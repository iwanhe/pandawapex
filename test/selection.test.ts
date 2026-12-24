import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseSpec } from '../src/spec/import.ts';
import { exportSpec } from '../src/spec/export.ts';
import { Browser, formFields, setup, type Env } from './helpers.ts';

// Paket C: row selection in a content row. A box per row whose value is the row's key; the ticked keys go into a hidden
// page item (joined with ':'), checked against the region's query when the page is submitted. Example: emp page 11.
let env: Env;
before(async () => { env = await setup(); });
after(async () => { await env?.close(); });

const EMP = readFileSync(new URL('../examples/emp/app.yaml', import.meta.url), 'utf8');
const boxes = (body: string) => [...body.matchAll(/<input type="(checkbox|radio)" name="P11_PILIH" value="([^"]*)"( checked)?>/g)]
   .map(m => ({ type: m[1], value: m[2], checked: !!m[3] }));

async function as(user: string): Promise<Browser> {
   const b = new Browser(env);
   await b.login(user);
   return b;
}
async function empno(nama: string): Promise<string> {
   return String((await env.pool.query(`select empno from ${env.schema}.karyawan where nama = $1`, [nama])).rows[0].empno);
}
async function enrolled(): Promise<string[]> {
   return (await env.pool.query(`select p.pelatihan || ':' || k.nama as x from ${env.schema}.peserta_pelatihan p join ${env.schema}.karyawan k using (empno) order by 1`)).rows.map(r => r.x);
}

describe('spec', () => {
   // page 11 is the last page of the example: its regions and items can be swapped in by text
   const page11 = (fn: (s: string) => string) => EMP.replace(/(  - page: 11[\s\S]*)$/, (m) => fn(m));

   test('the example is accepted, and the selection comes back from export unchanged', async () => {
      parseSpec(EMP);
      const spec = await exportSpec(env.pool, env.ws, 'emp');
      const d = spec.pages.find(p => p.page === 11)!.regions!.find(r => r.static_id === 'calon')!.display!;
      assert.deepEqual(d.selection, { item: 'P11_PILIH', key: 'EMPNO' });
   });

   test('mistakes are refused with where they are', () => {
      const cases: [string, RegExp][] = [
         [page11(s => s.replace('type: content_row', 'type: cards')), /region calon: display.selection applies to content_row/],
         [page11(s => s.replace('item: P11_PILIH, key: EMPNO', 'item: P11_TIDAK_ADA, key: EMPNO')), /display.selection.item P11_TIDAK_ADA is not an item on page 11/],
         [page11(s => s.replace('{ name: P11_PILIH, type: hidden }', '{ name: P11_PILIH, type: text, label: Pilih }')), /P11_PILIH must be a hidden item/],
         [page11(s => s.replace('{ name: P11_PILIH, type: hidden }', '{ name: P11_PILIH, type: hidden, protection: checksum_session }')), /P11_PILIH: leave protection out/],
         [page11(s => s.replace('selection: { item: P11_PILIH, key: EMPNO }', 'selection: { item: P11_PILIH }')), /key/],
      ];
      for (const [text, re] of cases) assert.throws(() => parseSpec(text), re, `should be refused: ${re}`);
   });
});

describe('content row with a selection (emp page 11)', () => {
   test('a box per row, named after the hidden item, with the key as value; no hidden input of its own', async () => {
      const b = await as('iwan');
      const r = await b.open(`${env.base}/11`);
      assert.equal(r.statusCode, 200, r.body.slice(0, 400));
      const bx = boxes(r.body);
      assert.equal(bx.length, 5, 'one per row on the shown page (page size 5)');
      assert.ok(bx.every(x => x.type === 'checkbox' && !x.checked));
      assert.match(r.body, /<span class="r-sr-only">Pilih Agus Prasetyo<\/span>/);
      assert.match(r.body, /data-selection="P11_PILIH"/);
      assert.match(r.body, /<label class="r-choice" data-select-all hidden>/, 'select all waits for the script');
      assert.match(r.body, /role="status"[^>]*>Belum ada yang dipilih</);
      assert.doesNotMatch(r.body, /type="hidden" name="P11_PILIH"/);
   });

   test('the page is for the SDM group only', async () => {
      const tamu = await as('tamu');
      const r = await tamu.get(`${env.base}/11`);
      assert.notEqual(r.statusCode, 200);
   });

   test('nothing ticked: the validation stops the submit, the chosen training stays', async () => {
      const b = await as('iwan');
      const form = formFields((await b.open(`${env.base}/11`)).body);
      const r = await b.post(`${env.base}/11`, { ...form, P11_PELATIHAN: 'K3', REQUEST: 'DAFTAR' });
      assert.equal(r.statusCode, 422, r.body.slice(0, 400));
      assert.match(r.body, /Centang minimal satu karyawan di &quot;Pilih peserta&quot;\./);
      assert.match(r.body, /<option value="K3" selected>/);
      assert.deepEqual(await enrolled(), []);
   });

   test('a failed submit keeps the ticks and shows how many', async () => {
      const b = await as('iwan');
      const [agus, dewi] = [await empno('Agus Prasetyo'), await empno('Dewi Lestari')];
      const form = formFields((await b.open(`${env.base}/11`)).body);
      const r = await b.post(`${env.base}/11`, { ...form, P11_PELATIHAN: '', P11_PILIH: [agus, dewi], REQUEST: 'DAFTAR' });
      assert.equal(r.statusCode, 422);
      assert.deepEqual(boxes(r.body).filter(x => x.checked).map(x => x.value).sort(), [agus, dewi].sort());
      assert.match(r.body, /role="status"[^>]*>2 dipilih</);
   });

   test('two ticked rows are enrolled once; enrolling again adds nothing; the ticks are cleared', async () => {
      const b = await as('iwan');
      const [agus, dewi] = [await empno('Agus Prasetyo'), await empno('Dewi Lestari')];
      for (let i = 0; i < 2; i++) {
         const form = formFields((await b.open(`${env.base}/11`)).body);
         const r = await b.post(`${env.base}/11`, { ...form, P11_PELATIHAN: 'K3', P11_PILIH: [agus, dewi], REQUEST: 'DAFTAR' });
         assert.equal(r.statusCode, 303, r.body.slice(0, 600));
      }
      assert.deepEqual(await enrolled(), ['K3:Agus Prasetyo', 'K3:Dewi Lestari']);
      const after = await b.open(`${env.base}/11`);
      assert.match(after.body, /Peserta pelatihan tercatat\./);
      assert.equal(boxes(after.body).filter(x => x.checked).length, 0);
      assert.match(after.body, /K3 dasar/);
   });

   test('a key the query does not return (an inactive employee, a made-up number) is refused; nothing is saved', async () => {
      const b = await as('iwan');
      const maria = await empno('Maria Ulfa');
      await env.pool.query(`update ${env.schema}.karyawan set aktif = false where empno = $1`, [maria]);
      try {
         for (const bad of [[maria], ['999999'], ['1 or 1=1']]) {
            const form = formFields((await b.open(`${env.base}/11`)).body);
            const r = await b.post(`${env.base}/11`, { ...form, P11_PELATIHAN: 'EXCEL', P11_PILIH: bad, REQUEST: 'DAFTAR' });
            assert.equal(r.statusCode, 422, `${bad}: ${r.body.slice(0, 300)}`);
            assert.match(r.body, /Pilihan di Pilih peserta tidak dapat dipakai/);
         }
         assert.ok(!(await enrolled()).some(x => x.startsWith('EXCEL:')));
      } finally {
         await env.pool.query(`update ${env.schema}.karyawan set aktif = true where empno = $1`, [maria]);
      }
   });

   test('in English: the count and the hidden label', async () => {
      const b = await as('iwan');
      b.headers['accept-language'] = 'en';
      const r = await b.open(`${env.base}/11`);
      assert.match(r.body, /role="status"[^>]*>Nothing selected</);
      assert.match(r.body, /data-some="%0 selected"/);
      assert.match(r.body, /Select all on this page/);
   });
});

describe('one row only (multiple: false)', () => {
   let one: Env;
   before(async () => { one = await setup(EMP.replace('selection: { item: P11_PILIH, key: EMPNO }', 'selection: { item: P11_PILIH, key: EMPNO, multiple: false }')); });
   after(async () => { await one?.close(); });

   test('radio buttons, no "select all"; two keys at once are refused', async () => {
      const b = new Browser(one);
      await b.login('iwan');
      const page = await b.open(`${one.base}/11`);
      const bx = boxes(page.body);
      assert.ok(bx.length > 0 && bx.every(x => x.type === 'radio'));
      assert.doesNotMatch(page.body, /data-select-all/);
      const form = formFields(page.body);
      const r = await b.post(`${one.base}/11`, { ...form, P11_PELATIHAN: 'K3', P11_PILIH: [bx[0].value, bx[1].value], REQUEST: 'DAFTAR' });
      assert.equal(r.statusCode, 422);
      assert.match(r.body, /Pilih satu baris saja di Pilih peserta\./);
      const ok = await b.post(`${one.base}/11`, { ...formFields((await b.open(`${one.base}/11`)).body), P11_PELATIHAN: 'K3', P11_PILIH: bx[0].value, REQUEST: 'DAFTAR' });
      assert.equal(ok.statusCode, 303, ok.body.slice(0, 400));
   });
});
