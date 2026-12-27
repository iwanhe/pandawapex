import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { addDeveloper } from '../src/cli/commands.ts';
import { refusal } from '../src/builder/sql.ts';
import { Browser, field, setup, type Env } from './helpers.ts';

// Alat developer PR 1: SQL Commands in the builder (padanan APEX SQL Workshop > SQL Commands). One statement at a time,
// as the workspace role, rolled back unless "Simpan perubahan (commit)" is ticked; history per developer.
const PW = 'rahasia-dev-123';
let env: Env;
before(async () => {
   env = await setup();
   await addDeveloper(env.pool, env.ws, 'admin', PW);
   await addDeveloper(env.pool, env.ws, 'budi', PW);
});
after(async () => { await env?.close(); });

async function devLogin(user = 'admin') {
   const b = new Browser(env);
   const page = await b.get('/builder/login');
   await b.post('/builder/login', { __csrf: field(page.body, '__csrf')!, workspace: env.ws, username: user, password: PW, return: '/builder' });
   return b;
}
async function run(b: Browser, sql: string, extra: Record<string, string> = {}) {
   const page = await b.get('/builder/sql');
   return b.post('/builder/sql', { __csrf: field(page.body, '__csrf')!, schema: env.schema, sql, action: 'run', ...extra });
}
const heads = (body: string) => [...body.matchAll(/<th scope="col"(?: class="r-num")?>([^<]*)<\/th>/g)].map(m => m[1]);
const rowsOf = (body: string) => {
   const t = /<table class="r-table r-table--compact" id="sql-rows">([\s\S]*?)<\/table>/.exec(body);
   if (!t) return [];
   return [...t[1]!.matchAll(/<tr>((?:<td[\s\S]*?<\/td>)+)<\/tr>/g)].map(m => [...m[1]!.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(c => c[1]!.replace(/<[^>]+>/g, '')));
};
const count = async (sql: string) => Number((await env.pool.query(sql)).rows[0].n);

describe('SQL Commands', () => {
   test('refusal: empty, transaction control and role changes are not run', () => {
      assert.match(refusal('  -- nothing\n')!, /Tulis satu perintah/);
      for (const s of ['commit', 'BEGIN', '/* x */ rollback;', 'start transaction', 'savepoint a', 'set role postgres', 'reset role', 'set session authorization postgres', 'vacuum']) {
         assert.ok(refusal(s), s);
      }
      for (const s of ['select 1', '-- komentar\nupdate x set a = 1', 'with q as (select 1) select * from q', "do $$ begin perform 1; end $$", 'create table t (a int)', 'commit_log']) {
         assert.equal(refusal(s.replace('commit_log', 'select 1 as commit_log')), null, s);
      }
   });

   test('the page: menu, schema of the workspace, editor, run and CSV; a developer of the workspace only', async () => {
      const anon = new Browser(env);
      const r = await anon.get('/builder/sql');
      assert.equal(r.statusCode, 303);
      assert.match(String(r.headers.location), /^\/builder\/login/);
      const b = await devLogin();
      const page = await b.get('/builder/sql');
      assert.equal(page.statusCode, 200);
      assert.match(page.body, /<a href="\/builder\/sql" aria-current="page">[\s\S]*?SQL Commands<\/span><\/a>/);
      assert.match(page.body, new RegExp(`<option value="${env.schema}" selected>`));
      assert.match(page.body, /<textarea class="r-input r-mono r-prop-code r-sql__text" id="sql-text" name="sql"[^>]*data-ctrl-enter autofocus>/);
      assert.match(page.body, /<button type="submit" class="r-btn r-btn--primary" name="action" value="run">/);
      assert.match(page.body, /name="action" value="csv">/);
      assert.match(page.body, /<input type="checkbox" name="commit" value="1" aria-describedby/);
      assert.match(page.body, /Berjalan sebagai <span class="r-mono">ws_/);
      assert.match(page.body, /Belum ada riwayat/);
   });

   test('a query: columns, rows as PostgreSQL writes them, null, numbers right-aligned, bytea as its size', async () => {
      const b = await devLogin();
      const r = await run(b, `select empno, nama, gaji, aktif, tgl_masuk, null::text as kosong, '\\x0102'::bytea as berkas
                                from karyawan where empno = (select min(empno) from karyawan);`);
      assert.equal(r.statusCode, 200, r.body.slice(0, 2000));
      assert.deepEqual(heads(r.body).slice(0, 7), ['empno', 'nama', 'gaji', 'aktif', 'tgl_masuk', 'kosong', 'berkas']);
      const [row] = rowsOf(r.body);
      assert.equal(row![3], 't');
      assert.match(row![4]!, /^\d{4}-\d{2}-\d{2}$/);
      assert.equal(row![5], '(null)');
      assert.equal(row![6], '(bytea, 2 byte)');
      assert.match(r.body, /<th scope="col" class="r-num">gaji<\/th>/);
      assert.match(r.body, /role="status">1 baris · \d+ ms</);
      assert.doesNotMatch(r.body, /· dibatalkan \(rollback\)/, 'a query changes nothing, so no rollback note');
      // the statement stays in the editor
      assert.match(r.body, /data-ctrl-enter>select empno, nama/);
   });

   test('more rows than shown: 500 on the page, CSV up to 10.000', async () => {
      const b = await devLogin();
      const r = await run(b, 'select g as n from generate_series(1, 600) g');
      assert.equal(rowsOf(r.body).length, 500);
      assert.match(r.body, /500 baris pertama ditampilkan \(masih ada lagi\)/);
      const page = await b.get('/builder/sql');
      const csv = await b.post('/builder/sql', { __csrf: field(page.body, '__csrf')!, schema: env.schema, sql: 'select g as n from generate_series(1, 600) g', action: 'csv' });
      assert.equal(csv.statusCode, 200);
      assert.match(String(csv.headers['content-disposition']), /attachment; filename="sql-.+-\d{4}-\d{2}-\d{2}\.csv"/);
      const lines = csv.body.replace(/^\uFEFF/, '').trim().split(/\r?\n/);
      assert.equal(lines.length, 601);
      assert.equal(lines[0], 'n');
   });

   test('DML is rolled back unless commit is ticked; the result still shows', async () => {
      const b = await devLogin();
      const before = await count(`select count(*) as n from ${env.schema}.departemen`);
      let r = await run(b, "insert into departemen (nama, lokasi) values ('SQL Uji', 'Kudus') returning nama");
      assert.equal(r.statusCode, 200);
      assert.match(r.body, /1 baris ditambah · dibatalkan \(rollback\)/);
      assert.deepEqual(rowsOf(r.body), [['SQL Uji']], 'RETURNING rows are shown');
      assert.equal(await count(`select count(*) as n from ${env.schema}.departemen`), before);
      r = await run(b, "insert into departemen (nama, lokasi) values ('SQL Uji', 'Kudus')", { commit: '1' });
      assert.match(r.body, /1 baris ditambah · disimpan \(commit\)/);
      assert.match(r.body, /<input type="checkbox" name="commit" value="1" checked/, 'the box stays ticked');
      assert.equal(await count(`select count(*) as n from ${env.schema}.departemen`), before + 1);
      r = await run(b, "update departemen set lokasi = 'Jepara' where nama = 'SQL Uji'");
      assert.match(r.body, /1 baris diubah · dibatalkan/);
      // a WITH that changes data cannot be read through a cursor: it runs as it is
      r = await run(b, "with d as (delete from departemen where nama = 'SQL Uji' returning nama) select count(*) as n from d", { commit: '1' });
      assert.equal(r.statusCode, 200, r.body.slice(0, 1500));
      assert.deepEqual(rowsOf(r.body), [['1']]);
      assert.match(r.body, /disimpan \(commit\)/);
      assert.equal(await count(`select count(*) as n from ${env.schema}.departemen`), before);
   });

   test('DDL and DO blocks: rolled back by default, kept with commit', async () => {
      const b = await devLogin();
      const exists = () => count(`select count(*) as n from pg_tables where schemaname = '${env.schema}' and tablename = 'sql_uji'`);
      let r = await run(b, 'create table sql_uji (a int)');
      assert.match(r.body, /CREATE berhasil · dibatalkan \(rollback\)/);
      assert.equal(await exists(), 0);
      r = await run(b, 'create table sql_uji (a int)', { commit: '1' });
      assert.match(r.body, /CREATE berhasil · disimpan \(commit\)/);
      assert.equal(await exists(), 1);
      r = await run(b, 'do $$ begin insert into sql_uji values (1); insert into sql_uji values (2); end $$', { commit: '1' });
      assert.match(r.body, /DO berhasil · disimpan/);
      assert.equal(await count(`select count(*) as n from ${env.schema}.sql_uji`), 2);
      await run(b, 'drop table sql_uji', { commit: '1' });
      assert.equal(await exists(), 0);
   });

   test('errors: the message, where it is, and nothing kept; two statements, transaction control, wrong schema refused', async () => {
      const b = await devLogin();
      let r = await run(b, 'select empno,\n       nmaa\n  from karyawan');
      assert.equal(r.statusCode, 422);
      assert.match(r.body, /Perintah gagal/);
      assert.match(r.body, /column &quot;nmaa&quot; does not exist|column "nmaa" does not exist/);
      assert.match(r.body, /Baris 2, kolom 8\. Kode <span class="r-mono">42703<\/span>\. Tidak ada yang tersimpan\./);
      r = await run(b, "select 1; update departemen set lokasi = 'X'");
      assert.equal(r.statusCode, 422);
      assert.match(r.body, /cannot insert multiple commands into a prepared statement/);
      assert.equal(await count(`select count(*) as n from ${env.schema}.departemen where lokasi = 'X'`), 0);
      r = await run(b, 'commit');
      assert.equal(r.statusCode, 422);
      assert.match(r.body, /Perintah tidak dijalankan[\s\S]*COMMIT tidak dijalankan di SQL Commands/);
      assert.match(refusal('set role postgres')!, /SET ROLE tidak dijalankan di SQL Commands: perintah selalu berjalan sebagai role workspace\./);
      assert.match(refusal('vacuum karyawan')!, /VACUUM tidak dijalankan di SQL Commands: perintah ini tidak bisa berjalan di dalam transaksi\./);
      assert.doesNotMatch(refusal('set role postgres')!, /Centang/);
      const page = await b.get('/builder/sql');
      r = await b.post('/builder/sql', { __csrf: field(page.body, '__csrf')!, schema: 'rpx', sql: 'select 1', action: 'run' });
      assert.equal(r.statusCode, 422);
      assert.match(r.body, /Pilih skema workspace ini\./);
      r = await b.post('/builder/sql', { schema: env.schema, sql: 'select 1', action: 'run' });
      assert.equal(r.statusCode, 403, 'no CSRF token');
      // CSV only for queries: nothing else is run for it
      r = await b.post('/builder/sql', { __csrf: field(page.body, '__csrf')!, schema: env.schema, sql: "insert into departemen (nama) values ('CSV')", action: 'csv', commit: '1' });
      assert.equal(r.statusCode, 422);
      assert.match(r.body, /CSV hanya untuk query/);
      assert.equal(await count(`select count(*) as n from ${env.schema}.departemen where nama = 'CSV'`), 0);
   });

   test('as the workspace role: rpx.* is out of reach, the role cannot be left, a long statement is stopped', async () => {
      const b = await devLogin();
      let r = await run(b, 'select current_user as u, session_user as s');
      const [row] = rowsOf(r.body);
      assert.match(row![0]!, /^ws_/);
      assert.equal(row![0], row![1]);
      r = await run(b, 'select count(*) from rpx.app_users');
      assert.equal(r.statusCode, 422);
      assert.match(r.body, /permission denied/);
      r = await run(b, "select set_config('role', 'none', false) as x, current_user as u");
      assert.match(rowsOf(r.body)[0]?.[1] ?? r.body, /^ws_/);
      const old = process.env.RPX_SQL_TIMEOUT;
      process.env.RPX_SQL_TIMEOUT = '1';
      try {
         r = await run(b, 'select pg_sleep(3)');
         assert.equal(r.statusCode, 422);
         assert.match(r.body, /Dihentikan karena lebih dari 1 detik \(RPX_SQL_TIMEOUT\)/);
      } finally {
         if (old === undefined) delete process.env.RPX_SQL_TIMEOUT; else process.env.RPX_SQL_TIMEOUT = old;
      }
   });

   test('history: per developer, newest first, "Pakai lagi" fills the editor, 200 kept, clear', async () => {
      await env.pool.query('delete from rpx.sql_history');
      const b = await devLogin();
      await run(b, 'select 1 as satu');
      await run(b, "update departemen set lokasi = lokasi where nama = 'tidak ada'");
      await run(b, 'select nmaa from karyawan');
      const page = await b.get('/builder/sql');
      const hist = /<table class="r-table r-table--compact" id="sql-history">([\s\S]*?)<\/table>/.exec(page.body)![1]!;
      const texts = [...hist.matchAll(/<td class="r-mono r-sql__hist">([^<]*)<\/td>/g)].map(m => m[1]);
      assert.deepEqual(texts, ['select nmaa from karyawan', "update departemen set lokasi = lokasi where nama = &#39;tidak ada&#39;", 'select 1 as satu']);
      assert.match(hist, /<span class="r-badge r-badge--danger">Gagal<\/span>/);
      assert.match(hist, /UPDATE · 0 <span class="r-badge r-badge--info">rollback<\/span>/);
      // a query with the box ticked changed nothing: no commit badge
      await run(b, 'select 3 as tiga', { commit: '1' });
      const hq = /<table class="r-table r-table--compact" id="sql-history">([\s\S]*?)<\/table>/.exec((await b.get('/builder/sql')).body)![1]!;
      assert.match(hq, /select 3 as tiga<\/td><td>SELECT · 1<\/td>/);
      await env.pool.query("delete from rpx.sql_history where statement = 'select 3 as tiga'");
      const id = (await env.pool.query("select id from rpx.sql_history where statement = 'select 1 as satu'")).rows[0].id;
      const again = await b.get(`/builder/sql?h=${id}`);
      assert.match(again.body, /data-ctrl-enter autofocus>select 1 as satu<\/textarea>/);
      // another developer sees nothing of it, and cannot load it
      const budi = await devLogin('budi');
      const other = await budi.get(`/builder/sql?h=${id}`);
      assert.match(other.body, /Belum ada riwayat/);
      assert.match(other.body, /data-ctrl-enter autofocus><\/textarea>/);
      // only the latest 200 are kept
      const dev = (await env.pool.query("select id from rpx.dev_users where username = 'admin' and workspace_id = (select id from rpx.workspaces where name = $1)", [env.ws])).rows[0].id;
      await env.pool.query(`insert into rpx.sql_history (dev_user_id, schema_name, statement, ok, elapsed_ms) select $1, $2, 'select ' || g, true, 1 from generate_series(1, 205) g`, [dev, env.schema]);
      await run(b, 'select 2');
      assert.equal(await count(`select count(*) as n from rpx.sql_history where dev_user_id = '${dev}'`), 200);
      // newest first by number, not as text (id 9 must not come before id 10)
      const p1 = await b.get('/builder/sql');
      const shown = [...p1.body.matchAll(/<td class="r-mono r-sql__hist">([^<]*)<\/td>/g)].map(m => m[1]);
      assert.deepEqual(shown.slice(0, 3), ['select 2', 'select 205', 'select 204']);
      assert.equal(shown.length, 25);
      // clear
      const p2 = await b.get('/builder/sql');
      const cleared = await b.post('/builder/sql/history/clear', { __csrf: field(p2.body, '__csrf')! });
      assert.equal(cleared.statusCode, 303);
      assert.equal(await count(`select count(*) as n from rpx.sql_history where dev_user_id = '${dev}'`), 0);
      const after = await b.open('/builder/sql?cleared=1');
      assert.match(after.body, /Riwayat perintah dihapus\./);
   });
});
