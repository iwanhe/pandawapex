import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { exportSpec } from '../src/spec/export.ts';
import { parseSpec } from '../src/spec/import.ts';
import { Browser, field, formFields, setup, type Env } from './helpers.ts';

// Paket B runtime sesi 3: error handling per application (padanan APEX Error Handling Function). The emp example has
// messages for two constraints and a function for foreign key errors; page 20 below raises each kind on purpose.
const EMP = readFileSync(new URL('../examples/emp/app.yaml', import.meta.url), 'utf8');
const PROBE = `
  - page: 20
    name: Uji error
    regions:
      - static_id: uji
        title: Uji
        type: static
        items:
          - { name: P20_AKSI, type: text, label: Aksi }
        buttons:
          - { name: JALANKAN, label: Jalankan, hot: true }
          - { name: CEK, label: Cek, action: defined_by_da }
    processes:
      - name: uji
        type: plpgsql
        when_button: JALANKAN
        code: |
          if :P20_AKSI = 'unik' then
             insert into departemen (nama, lokasi) values ('Keuangan', 'X');
          elsif :P20_AKSI = 'fk' then
             delete from departemen where nama = 'Keuangan';
          elsif :P20_AKSI = 'lain' then
             raise exception 'Stok tidak cukup.';
          elsif :P20_AKSI = 'pembagian' then
             perform 1 / 0;
          end if;
    dynamic_actions:
      - name: cek
        event: click
        button: CEK
        actions:
          - action: execute_server_code
            items_to_submit: [P20_AKSI]
            code: |
              insert into departemen (nama, lokasi) values ('Keuangan', 'X');
`;

async function run(env: Env, aksi: string) {
   const b = new Browser(env);
   await b.login('iwan');
   const p = await b.open(`${env.base}/20`);
   return b.post(`${env.base}/20`, { ...formFields(p.body), P20_AKSI: aksi, REQUEST: 'JALANKAN' });
}
const alertOf = (body: string) => {
   const m = /<div class="r-alert r-alert--danger"[^>]*>[\s\S]*?<p class="r-alert__title">([^<]*)<\/p>(?:<p>([^<]*)<\/p>)?/.exec(body);
   return m ? { title: m[1], detail: m[2] ?? '' } : null;
};

describe('error handling of the application', () => {
   let env: Env;
   before(async () => { env = await setup(`${EMP}${PROBE}`); });
   after(async () => { await env?.close(); });

   test('a constraint with a message in the spec: the user reads that message, not the database one', async () => {
      const r = await run(env, 'unik');
      assert.equal(r.statusCode, 422);
      assert.deepEqual(alertOf(r.body), { title: 'Data belum tersimpan.', detail: 'Nama departemen sudah dipakai. Pakai nama lain.' });
      assert.doesNotMatch(r.body, /duplicate key/);
   });

   test('the function writes the message for a foreign key error; nothing it does is kept', async () => {
      const r = await run(env, 'fk');
      assert.equal(r.statusCode, 422);
      assert.equal(alertOf(r.body)?.detail, 'Data ini masih dipakai oleh data lain, jadi belum bisa dihapus atau diubah.');
      assert.equal((await env.pool.query(`select count(*)::int as n from ${env.schema}.departemen where nama = 'Keuangan'`)).rows[0].n, 1);
   });

   test('unhandled errors keep the default: process title and the database message', async () => {
      const r = await run(env, 'lain');
      assert.deepEqual(alertOf(r.body), { title: 'Proses &quot;uji&quot; gagal.', detail: 'Stok tidak cukup.' });
      const z = await run(env, 'pembagian');
      assert.deepEqual(alertOf(z.body), { title: 'Proses &quot;uji&quot; gagal.', detail: 'division by zero' });
   });

   test('dynamic action server code and grid rows go through the same handling', async () => {
      const b = new Browser(env);
      await b.login('iwan');
      const p = await b.open(`${env.base}/20`);
      const da = await b.post(`${env.base}/20/da`, { ...formFields(p.body), da: 'cek', a: '0', P20_AKSI: 'x' });
      assert.equal(da.statusCode, 422);
      assert.equal(JSON.parse(da.body).error, 'Nama departemen sudah dipakai. Pakai nama lain.');

      // grid page 7: deleting a department that still has people
      const g = await b.open(`${env.base}/7`);
      const at = g.body.indexOf('data-grid="grid_departemen"');
      const rows = [...g.body.slice(at).matchAll(/<tr data-row data-pk="([^"]+)" data-rv="([^"]+)"[^>]*>([\s\S]*?)<\/tr>/g)];
      const keu = rows.find(m => /data-col="NAMA" data-value="Keuangan"/.test(m[3]))!;
      const pk = keu[1].replace(/&quot;/g, '"');
      const save = await env.app.inject({
         method: 'POST', url: `${env.base}/7/region/grid_departemen/grid`,
         payload: { __csrf: field(g.body, '__csrf'), changes: [{ id: pk, op: 'delete', pk, rv: keu[2] }] },
         headers: { cookie: [...b.cookies].map(([k, v]) => `${k}=${v}`).join('; '), 'content-type': 'application/json' },
      });
      assert.equal(save.statusCode, 422, save.body);
      assert.equal(JSON.parse(save.body).problems[0].message, 'Data ini masih dipakai oleh data lain, jadi belum bisa dihapus atau diubah.');
   });

   test('error_handling is exported as written; a bad constraint name is refused', async () => {
      const spec = await exportSpec(env.pool, env.ws, 'emp');
      assert.equal(spec.error_handling?.constraints?.departemen_nama_key, 'Nama departemen sudah dipakai. Pakai nama lain.');
      assert.match(spec.error_handling?.function ?? '', /rpx_rt\.error\(\) ->> 'code' = '23503'/);
      const bad = EMP.replace('    departemen_nama_key:', '    "Nama Salah":');
      assert.throws(() => parseSpec(bad), /error_handling/);
   });
});

describe('error handling: reference codes, and a function that fails', () => {
   let env: Env;
   const spec = `${EMP.replace('error_handling:\n', 'error_handling:\n  hide_database_messages: true\n')
      .replace("    return null;   -- selain itu: pesan bawaan", "    if rpx_rt.error() ->> 'code' = '22012' then\n       insert into departemen (nama, lokasi) values ('Jejak handler', 'X');\n       return 1 / 0;\n    end if;\n    return null;")}${PROBE}`;
   before(async () => { env = await setup(spec); });
   after(async () => { await env?.close(); });

   test('an unhandled database error shows a reference code; a message the developer raised is still shown', async () => {
      const r = await run(env, 'pembagian');
      const a = alertOf(r.body)!;
      assert.equal(a.title, 'Data belum tersimpan.');
      assert.match(a.detail, /^Data tidak dapat diproses\. Sampaikan kode referensi [0-9A-F]{8} kepada pengelola aplikasi\.$/);
      assert.doesNotMatch(r.body, /division by zero/);
      // the function failed (1/0 in it): the default applies, and what it wrote is gone
      assert.equal((await env.pool.query(`select count(*)::int as n from ${env.schema}.departemen where nama = 'Jejak handler'`)).rows[0].n, 0);
      const l = await run(env, 'lain');
      assert.deepEqual(alertOf(l.body), { title: 'Proses &quot;uji&quot; gagal.', detail: 'Stok tidak cukup.' });
   });
});
