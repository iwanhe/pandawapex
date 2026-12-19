import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSpec, SpecError } from '../src/spec/import.ts';
import { Browser, field, formFields, links, setup, type Env } from './helpers.ts';

// Setelah checkpoint 4: file item (padanan APEX "File Browse" dengan penyimpanan di kolom BLOB). The form posts as
// multipart; the upload goes into a bytea column of the form's table, with its name and MIME type in other columns.
// emp page 2: P2_FOTO -> karyawan.foto / foto_nama / foto_mime, at most 512 KB, PNG or JPG.

const problems = (text: string) => {
   try { parseSpec(text); } catch (e) { if (e instanceof SpecError) return e.problems.join('\n'); throw e; }
   return '';
};
const spec = (region: string, item: string) => `
app: up
name: Uji unggah
parsing_schema: demo_app
pages:
  - page: 1
    name: Satu
    regions:
      - static_id: f
        type: ${region}
        source: { ${region === 'form' ? 'table: karyawan' : 'html: ""'} }
        items:${region === 'form' ? '\n          - { name: P1_ID, type: hidden, source: { column: empno, pk: true } }' : ''}
          - ${item}
`;

describe('file items: spec checks', () => {
   test('valid: in a form region on a bytea column, with name/type columns, size and accepted types', () => {
      assert.equal(problems(spec('form', '{ name: P1_F, type: file, source: { column: foto }, file: { filename_column: foto_nama, mime_column: foto_mime, max_size_kb: 100, accept: ".pdf,image/*" } }')), '');
      assert.equal(problems(spec('form', '{ name: P1_F, type: file, source: { column: foto } }')), '');
   });
   const cases: [string, string, string, RegExp][] = [
      ['outside a form region', 'static', '{ name: P1_F, type: file }', /a file item belongs in a form region with source.column/],
      ['without a column', 'form', '{ name: P1_F, type: file }', /a file item belongs in a form region with source.column/],
      ['as primary key', 'form', '{ name: P1_F, type: file, source: { column: foto, pk: true } }', /cannot be the primary key/],
      ['with a default', 'form', '{ name: P1_F, type: file, default: x, source: { column: foto } }', /has no default/],
      ['file settings on a text item', 'form', '{ name: P1_F, type: text, file: { max_size_kb: 10 } }', /file settings only apply to a file item/],
      ['a size above 20 MB', 'form', '{ name: P1_F, type: file, source: { column: foto }, file: { max_size_kb: 30000 } }', /must be <= 20480/],
   ];
   for (const [name, region, item, re] of cases) test(`rejected: ${name}`, () => assert.match(problems(spec(region, item)), re));
});

// a tiny PNG (signature + IHDR is enough here: the server does not look inside)
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('rpx-test-image')]);

type Part = { name: string; value: string } | { name: string; filename: string; type: string; data: Buffer };
function multipart(parts: Part[]) {
   const boundary = '----rpxtest' + Math.random().toString(16).slice(2);
   const chunks: Buffer[] = [];
   for (const p of parts) {
      chunks.push(Buffer.from(`--${boundary}\r\n`));
      if ('value' in p) chunks.push(Buffer.from(`Content-Disposition: form-data; name="${p.name}"\r\n\r\n${p.value}\r\n`));
      else {
         chunks.push(Buffer.from(`Content-Disposition: form-data; name="${p.name}"; filename="${p.filename}"\r\nContent-Type: ${p.type}\r\n\r\n`));
         chunks.push(p.data, Buffer.from('\r\n'));
      }
   }
   chunks.push(Buffer.from(`--${boundary}--\r\n`));
   return { payload: Buffer.concat(chunks), type: `multipart/form-data; boundary=${boundary}` };
}

describe('file items: emp page 2 (Foto)', () => {
   let env: Env;
   before(async () => { env = await setup(); });
   after(async () => { await env?.close(); });

   const db = async (sql: string, params: unknown[] = []) => (await env.pool.query(sql.replaceAll('demo_app', env.schema), params)).rows;
   const foto = async (nama: string) => (await db('select foto, foto_nama, foto_mime, jabatan from demo_app.karyawan where nama = $1', [nama]))[0];
   async function openRow(b: Browser, name: string) {
      const list = await b.open(`${env.base}/1`);
      const id = (await db('select empno from demo_app.karyawan where nama = $1', [name]))[0].empno;
      const form = await b.open(links(list.body).find(l => l.includes(`P2_EMPNO=${id}&`))!);
      return { id, body: form.body, fields: formFields(form.body) };
   }
   /** post the form as the browser does with a file item: every field as a part, the file box as a file part */
   const send = (b: Browser, fields: Record<string, string>, file?: { filename: string; type: string; data: Buffer }) => {
      const parts: Part[] = Object.entries(fields).map(([name, value]) => ({ name, value }));
      parts.push({ name: 'P2_FOTO', filename: file?.filename ?? '', type: file?.type ?? 'application/octet-stream', data: file?.data ?? Buffer.alloc(0) });
      const m = multipart(parts);
      return env.app.inject({ method: 'POST', url: `${env.base}/2`, payload: m.payload,
         headers: { 'content-type': m.type, cookie: [...b.cookies].map(([k, v]) => `${k}=${v}`).join('; ') } });
   };
   const get = (b: Browser | null, url: string) => env.app.inject({ method: 'GET', url,
      headers: b ? { cookie: [...b.cookies].map(([k, v]) => `${k}=${v}`).join('; ') } : {} });

   test('the form posts as multipart and offers a file box with the accepted types; no stored file yet', async () => {
      const b = new Browser(env);
      await b.login();
      const r = await openRow(b, 'Bambang Sutrisno');
      assert.match(r.body, /<form method="post" action="[^"]+\/2" enctype="multipart\/form-data" novalidate>/);
      assert.match(r.body, /<input class="r-input r-input--file" type="file" id="P2_FOTO" name="P2_FOTO"[^>]* accept="image\/png,image\/jpeg" data-max-kb="512">/);
      assert.match(r.body, /<span class="r-help r-file__note">Maksimal 512 KB\.<\/span>/);
      assert.doesNotMatch(r.body, /Berkas tersimpan/);
   });

   test('an upload is stored with its name and type; the form links to it; the link downloads it', async () => {
      const b = new Browser(env);
      await b.login();
      const r = await openRow(b, 'Bambang Sutrisno');
      const res = await send(b, { ...r.fields, REQUEST: 'SIMPAN' }, { filename: 'C:\\fakepath\\bambang.png', type: 'image/png', data: PNG });
      assert.equal(res.statusCode, 303, res.body);
      const row = await foto('Bambang Sutrisno');
      assert.ok(Buffer.compare(row.foto, PNG) === 0, 'the bytes as sent');
      assert.deepEqual([row.foto_nama, row.foto_mime], ['bambang.png', 'image/png']);
      const again = await openRow(b, 'Bambang Sutrisno');
      assert.match(again.body, /Berkas tersimpan: <a href="(\/r\/[^"]+\/2\/file\/P2_FOTO)" download>bambang\.png<\/a>/);
      const url = /Berkas tersimpan: <a href="([^"]+)"/.exec(again.body)![1];
      const dl = await get(b, url);
      assert.equal(dl.statusCode, 200);
      assert.equal(dl.headers['content-type'], 'image/png');
      assert.match(String(dl.headers['content-disposition']), /^attachment; filename="bambang\.png"; filename\*=UTF-8''bambang\.png$/);
      assert.ok(Buffer.compare(dl.rawPayload, PNG) === 0);
      // the stored file satisfies a required check and is not marked required in the box
      assert.doesNotMatch(again.body, /id="P2_FOTO" name="P2_FOTO" required/);
   });

   test('saving without choosing a file keeps the stored one (multipart and plain posts)', async () => {
      const b = new Browser(env);
      await b.login();
      const r = await openRow(b, 'Bambang Sutrisno');
      assert.equal((await send(b, { ...r.fields, P2_JABATAN: 'Pengembang Senior', REQUEST: 'SIMPAN' })).statusCode, 303);
      let row = await foto('Bambang Sutrisno');
      assert.equal(row.jabatan, 'Pengembang Senior');
      assert.ok(Buffer.compare(row.foto, PNG) === 0);
      const r2 = await openRow(b, 'Bambang Sutrisno');
      assert.equal((await b.post(`${env.base}/2`, { ...r2.fields, P2_JABATAN: 'Pengembang APEX', REQUEST: 'SIMPAN' })).statusCode, 303);
      row = await foto('Bambang Sutrisno');
      assert.equal(row.jabatan, 'Pengembang APEX');
      assert.equal(row.foto_nama, 'bambang.png');
   });

   test('too large, the wrong type or an empty file: refused with a message, nothing changes, the stored file stays offered', async () => {
      const b = new Browser(env);
      await b.login();
      const before_ = await foto('Bambang Sutrisno');
      const cases: [{ filename: string; type: string; data: Buffer }, RegExp][] = [
         [{ filename: 'besar.png', type: 'image/png', data: Buffer.alloc(513 * 1024, 1) }, /Foto terlalu besar: maksimal 512 KB\./],
         [{ filename: 'cv.txt', type: 'text/plain', data: Buffer.from('halo') }, /Foto harus berupa berkas image\/png, image\/jpeg\./],
         [{ filename: 'kosong.png', type: 'image/png', data: Buffer.alloc(0) }, /Foto: berkas yang dipilih kosong\./],
      ];
      for (const [file, re] of cases) {
         const r = await openRow(b, 'Bambang Sutrisno');
         const res = await send(b, { ...r.fields, P2_JABATAN: 'Jangan disimpan', REQUEST: 'SIMPAN' }, file);
         assert.equal(res.statusCode, 422, file.filename);
         assert.match(res.body, re);
         assert.match(res.body, /Berkas tersimpan: <a [^>]*>bambang\.png<\/a>/);
         assert.deepEqual(await foto('Bambang Sutrisno'), before_);
      }
   });

   test('another field failing its check: the chosen file is not kept and not stored', async () => {
      const b = new Browser(env);
      await b.login();
      const r = await openRow(b, 'Bambang Sutrisno');
      const res = await send(b, { ...r.fields, P2_NAMA: '', REQUEST: 'SIMPAN' }, { filename: 'baru.jpg', type: 'image/jpeg', data: Buffer.from('jpeg') });
      assert.equal(res.statusCode, 422);
      assert.match(res.body, /Berkas tersimpan: <a [^>]*>bambang\.png<\/a>/, 'still the stored file, not the refused choice');
      assert.equal((await foto('Bambang Sutrisno')).foto_nama, 'bambang.png');
   });

   test('a file replaced by someone else meanwhile stops the second save (lost update)', async () => {
      const a = new Browser(env), b = new Browser(env);
      await a.login(); await b.login();
      const ra = await openRow(a, 'Bambang Sutrisno');
      const rb = await openRow(b, 'Bambang Sutrisno');
      assert.equal((await send(a, { ...ra.fields, REQUEST: 'SIMPAN' }, { filename: 'bambang.png', type: 'image/png', data: Buffer.concat([PNG, Buffer.from('v2')]) })).statusCode, 303);
      const res = await send(b, { ...rb.fields, P2_JABATAN: 'Tumpang tindih', REQUEST: 'SIMPAN' });
      assert.equal(res.statusCode, 422);
      assert.match(res.body, /Data diubah pengguna lain/);
   });

   test('the stored file can be removed without choosing another; a chosen file wins over the box; a failed submit keeps it', async () => {
      const b = new Browser(env);
      await b.login();
      let r = await openRow(b, 'Bambang Sutrisno');
      assert.match(r.body, /<label class="r-choice r-file__remove"><input type="checkbox" name="__hapus_P2_FOTO" value="Y"> <span>Hapus berkas tersimpan<\/span><\/label>/);
      // another field failing: nothing is removed
      let res = await send(b, { ...r.fields, P2_NAMA: '', __hapus_P2_FOTO: 'Y', REQUEST: 'SIMPAN' });
      assert.equal(res.statusCode, 422);
      assert.match(res.body, /Berkas tersimpan: <a [^>]*>bambang\.png<\/a>/);
      assert.equal((await foto('Bambang Sutrisno')).foto_nama, 'bambang.png');
      // box ticked and a file chosen: the new file is stored
      r = await openRow(b, 'Bambang Sutrisno');
      res = await send(b, { ...r.fields, __hapus_P2_FOTO: 'Y', REQUEST: 'SIMPAN' }, { filename: 'ganti.png', type: 'image/png', data: PNG });
      assert.equal(res.statusCode, 303, res.body);
      assert.equal((await foto('Bambang Sutrisno')).foto_nama, 'ganti.png');
      // box ticked alone: data, name and type are emptied; the form offers an empty box again
      r = await openRow(b, 'Bambang Sutrisno');
      res = await send(b, { ...r.fields, P2_JABATAN: 'Tanpa foto', __hapus_P2_FOTO: 'Y', REQUEST: 'SIMPAN' });
      assert.equal(res.statusCode, 303, res.body);
      assert.deepEqual(await foto('Bambang Sutrisno'), { foto: null, foto_nama: null, foto_mime: null, jabatan: 'Tanpa foto' });
      const after_ = await openRow(b, 'Bambang Sutrisno');
      assert.doesNotMatch(after_.body, /Berkas tersimpan|__hapus_P2_FOTO/);
      // a plain (not multipart) post with the box and nothing stored changes nothing else
      res = await b.post(`${env.base}/2`, { ...after_.fields, __hapus_P2_FOTO: 'Y', REQUEST: 'SIMPAN' });
      assert.equal(res.statusCode, 303);
      assert.equal((await foto('Bambang Sutrisno')).jabatan, 'Tanpa foto');
   });

   test('the download needs the session and the page: none without login, none for a row nobody opened', async () => {
      const b = new Browser(env);
      await b.login();
      const url = `${env.base}/2/file/P2_FOTO`;
      assert.equal((await get(null, url)).statusCode, 401);
      // a fresh session has no row open on page 2
      assert.equal((await get(b, url)).statusCode, 404);
      assert.equal((await get(b, `${env.base}/2/file/P2_NAMA`)).statusCode, 404);
      // tamu (no SDM group) may not open page 2 at all
      const staf = new Browser(env);
      await staf.login('tamu');
      assert.equal((await get(staf, url)).statusCode, 403);
      void field;
   });
});
