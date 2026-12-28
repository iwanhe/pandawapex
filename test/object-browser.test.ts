import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { addDeveloper, createWorkspace } from '../src/cli/commands.ts';
import { ddlOf, listObjects, objectDetail } from '../src/builder/objects.ts';
import { Browser, field, setup, type Env } from './helpers.ts';

// Alat developer PR 2: Object Browser (padanan APEX SQL Workshop > Object Browser). The objects of the workspace's
// schemas from the catalog: columns, data (as the workspace role), indexes, constraints, DDL; links to the wizards.
const PW = 'rahasia-dev-123';
let env: Env;
before(async () => {
   env = await setup();
   await addDeveloper(env.pool, env.ws, 'admin', PW);
   const s = env.schema;
   await env.pool.query(`
      comment on table ${s}.karyawan is 'Data karyawan aktif dan nonaktif';
      comment on column ${s}.karyawan.gaji is 'Gaji pokok per bulan';
      create view ${s}.v_karyawan_aktif as select empno, nama, deptno from ${s}.karyawan where aktif;
      create materialized view ${s}.mv_jumlah as select deptno, count(*) as n from ${s}.karyawan group by deptno;
      create sequence ${s}.no_surat start with 100 increment by 5;
      create function ${s}.gaji_tahunan(p_empno int) returns numeric language sql stable as $$ select gaji * 12 from ${s}.karyawan where empno = p_empno $$;
      create function ${s}.gaji_tahunan(p_empno int, p_bulan int) returns numeric language sql stable as $$ select gaji * p_bulan from ${s}.karyawan where empno = p_empno $$;
      create procedure ${s}.tutup_buku() language plpgsql as $$ begin null; end $$;
      create table ${s}."Aneh Nama" (id int primary key, ket text check (length(ket) < 50), kode text unique);
      create table ${s}.tanpa_hak (id int primary key);
      revoke all on ${s}.tanpa_hak from ws_${env.ws};
      analyze ${s}.karyawan;
   `);
});
after(async () => { await env?.close(); });

async function devLogin() {
   const b = new Browser(env);
   const page = await b.get('/builder/login');
   await b.post('/builder/login', { __csrf: field(page.body, '__csrf')!, workspace: env.ws, username: 'admin', password: PW, return: '/builder' });
   return b;
}
const oidOf = async (name: string, cls = 'pg_class') =>
   Number((await env.pool.query(cls === 'pg_class' ? `select '${env.schema}.${name}'::regclass::oid::int as o` : `select '${env.schema}.${name}'::regprocedure::oid::int as o`)).rows[0].o);
const text = (body: string) => body.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('Object Browser', () => {
   test('catalog: every kind, overloaded functions apart, identity sequences belong to their column', async () => {
      const all = await listObjects(env.pool, env.schema);
      const byName = (n: string) => all.filter(o => o.name === n);
      assert.equal(byName('karyawan')[0]?.kind, 'table');
      assert.ok((byName('karyawan')[0]?.rows ?? 0) > 0, 'row estimate after analyze');
      assert.equal(byName('karyawan')[0]?.comment, 'Data karyawan aktif dan nonaktif');
      assert.equal(byName('v_karyawan_aktif')[0]?.kind, 'view');
      assert.equal(byName('mv_jumlah')[0]?.kind, 'mview');
      assert.equal(byName('no_surat')[0]?.kind, 'sequence');
      assert.equal(byName('no_surat')[0]?.owner, null);
      const fns = byName('gaji_tahunan');
      assert.deepEqual(fns.map(f => f.args).sort(), ['p_empno integer', 'p_empno integer, p_bulan integer']);
      assert.equal(byName('tutup_buku')[0]?.kind, 'procedure');
      const idSeq = all.find(o => o.kind === 'sequence' && o.name.startsWith('karyawan_empno'));
      assert.match(idSeq?.owner ?? '', /karyawan\.empno$/);
      assert.equal(byName('Aneh Nama')[0]?.kind, 'table');
   });

   test('DDL: table with identity, defaults, constraints, extra index, comments; view; sequence; function; quoted names', async () => {
      const t = (await objectDetail(env.pool, env.schema, await oidOf('karyawan')))!;
      const ddl = ddlOf(t);
      assert.match(ddl, new RegExp(`^create table ${env.schema}\\.karyawan \\(`));
      assert.match(ddl, /empno integer generated (always|by default) as identity/);
      assert.match(ddl, /constraint karyawan_pkey PRIMARY KEY \(empno\)/);
      assert.match(ddl, /constraint \w+ FOREIGN KEY \(deptno\) REFERENCES (\w+\.)?departemen\(deptno\)/);
      assert.match(ddl, /CREATE INDEX karyawan_deptno_ix ON \S+ USING btree \(deptno\);/);
      assert.doesNotMatch(ddl, /CREATE UNIQUE INDEX karyawan_pkey/, 'indexes behind a constraint are not repeated');
      assert.match(ddl, new RegExp(`comment on table ${env.schema}\\.karyawan is 'Data karyawan aktif dan nonaktif';`));
      assert.match(ddl, new RegExp(`comment on column ${env.schema}\\.karyawan\\.gaji is 'Gaji pokok per bulan';`));
      // the DDL really rebuilds the table
      const rebuilt = ddl.replaceAll(`${env.schema}.karyawan`, `${env.schema}.karyawan_salinan`).replace(/constraint (\w+)/g, 'constraint $1_s')
         .replace(/CREATE INDEX karyawan_deptno_ix/, 'CREATE INDEX karyawan_salinan_ix');
      await env.pool.query(rebuilt);
      await env.pool.query(`drop table ${env.schema}.karyawan_salinan`);

      const v = ddlOf((await objectDetail(env.pool, env.schema, await oidOf('v_karyawan_aktif')))!);
      assert.match(v, new RegExp(`^create or replace view ${env.schema}\\.v_karyawan_aktif as\\nSELECT`));
      const mv = ddlOf((await objectDetail(env.pool, env.schema, await oidOf('mv_jumlah')))!);
      assert.match(mv, /^create materialized view [\s\S]*\nwith data;\n$/);
      const sq = ddlOf((await objectDetail(env.pool, env.schema, await oidOf('no_surat')))!);
      assert.match(sq, /start with 100\n   cache 1\n   no cycle;/);
      assert.match(sq, /increment by 5/);
      const fn = ddlOf((await objectDetail(env.pool, env.schema, await oidOf('gaji_tahunan(int, int)', 'pg_proc')))!);
      assert.match(fn, /CREATE OR REPLACE FUNCTION \S+\.gaji_tahunan\(p_empno integer, p_bulan integer\)/);
      const odd = ddlOf((await objectDetail(env.pool, env.schema, await oidOf('"Aneh Nama"')))!);
      assert.match(odd, new RegExp(`^create table ${env.schema}\\."Aneh Nama" \\(`));
      assert.match(odd, /CHECK \(length\(ket\) < 50\)/);
      assert.match(odd, /UNIQUE \(kode\)/);
   });

   test('list page: menu, schema, filter by kind and name, links by oid; empty filter result', async () => {
      const anon = new Browser(env);
      const r0 = await anon.get('/builder/objects');
      assert.equal(r0.statusCode, 303);
      const b = await devLogin();
      const r = await b.get('/builder/objects');
      assert.equal(r.statusCode, 200);
      assert.match(r.body, /<a href="\/builder\/objects" aria-current="page">[\s\S]*?Object Browser<\/span><\/a>/);
      assert.match(r.body, new RegExp(`<option value="${env.schema}" selected>`));
      assert.match(r.body, new RegExp(`href="/builder/objects/${env.schema}/${await oidOf('karyawan')}"`));
      assert.match(r.body, /<option value="function">Fungsi \(2\)<\/option>/);
      assert.match(text(r.body), /Data karyawan aktif dan nonaktif/);
      const f = await b.get(`/builder/objects?schema=${env.schema}&type=view`);
      assert.match(f.body, /v_karyawan_aktif/);
      assert.doesNotMatch(f.body, /id="obj-list"[\s\S]*>karyawan<\/a>/);
      assert.match(text(f.body), /1 dari \d+ objek/);
      const q = await b.get(`/builder/objects?schema=${env.schema}&q=GAJI`);
      assert.equal((q.body.match(/gaji_tahunan\(/g) ?? []).length, 2);
      // a table PostgreSQL has never analyzed says so instead of an empty cell; an analyzed one has its estimate
      await env.pool.query(`create table ${env.schema}.belum_dihitung (id int)`);
      const est = await b.get(`/builder/objects?schema=${env.schema}&type=table`);
      assert.match(est.body, /belum_dihitung<\/a><\/td>\s*<td>Tabel<\/td>\s*<td class="r-num"><span class="r-muted">belum dianalisis<\/span><\/td>/);
      assert.match(est.body, /> karyawan<\/a><\/td>\s*<td>Tabel<\/td>\s*<td class="r-num">\d/);
      await env.pool.query(`drop table ${env.schema}.belum_dihitung`);
      const none = await b.get(`/builder/objects?schema=${env.schema}&q=tidakada`);
      assert.match(none.body, /Tidak ada yang cocok/);
      // a schema of another workspace is not offered: the first own schema is used
      const other = await b.get('/builder/objects?schema=rpx');
      assert.match(other.body, new RegExp(`<option value="${env.schema}" selected>`));
      assert.doesNotMatch(other.body, /app_users/);
   });

   test('table page: columns with keys and comments, constraints and references, indexes, DDL tab', async () => {
      const b = await devLogin();
      const base = `/builder/objects/${env.schema}/${await oidOf('karyawan')}`;
      const r = await b.get(base);
      assert.equal(r.statusCode, 200);
      assert.match(r.body, /<h1[^>]*>karyawan<\/h1>/);
      assert.match(r.body, /<nav class="r-breadcrumb"[\s\S]*Object Browser/);
      assert.match(r.body, /aria-current="page">Kolom <span class="r-badge">\d+<\/span><\/a>/);
      const cols = /id="obj-columns">([\s\S]*?)<\/table>/.exec(r.body)![1]!;
      assert.match(cols, /<td class="r-mono">empno<\/td>[\s\S]*?PK/);
      assert.match(cols, /deptno<\/td>[\s\S]*?FK<\/span> <span class="r-mono">\S*departemen\.deptno/);
      assert.match(cols, /Gaji pokok per bulan/);
      assert.match(cols, /identity \((always|by default)\)/);
      const c = await b.get(`${base}?tab=constraints`);
      assert.match(c.body, /id="obj-constraints"[\s\S]*Primary key[\s\S]*Foreign key/);
      const dep = await b.get(`/builder/objects/${env.schema}/${await oidOf('departemen')}?tab=constraints`);
      assert.match(dep.body, /id="obj-refs"[\s\S]*karyawan/, 'referenced by karyawan');
      const i = await b.get(`${base}?tab=indexes`);
      assert.match(i.body, /karyawan_deptno_ix<\/td>\s*<td>biasa/);
      assert.match(i.body, /karyawan_pkey<\/td>\s*<td>primary key/);
      const d = await b.get(`${base}?tab=ddl`);
      assert.match(d.body, /<pre class="r-obj__ddl" tabindex="0" aria-label="DDL karyawan">create table/);
      // an unknown tab falls back to the first
      const u = await b.get(`${base}?tab=apa`);
      assert.match(u.body, /aria-current="page">Kolom/);
   });

   test('data tab: rows read as the workspace role, ordered by key, at most 25; a table the role may not read says so', async () => {
      const b = await devLogin();
      await env.pool.query(`insert into ${env.schema}."Aneh Nama" (id, ket) select g, 'baris ' || g from generate_series(1, 30) g`);
      const r = await b.get(`/builder/objects/${env.schema}/${await oidOf('"Aneh Nama"')}?tab=data`);
      assert.equal(r.statusCode, 200);
      assert.match(r.body, /25 baris pertama ditampilkan \(masih ada lagi\)[^<]*Buka di SQL Commands untuk melihat lebih banyak\./);
      const t = /id="sql-rows">([\s\S]*?)<\/table>/.exec(r.body)![1]!;
      const ids = [...t.matchAll(/<tr><td class="r-num">(\d+)<\/td>/g)].map(m => Number(m[1]));
      assert.deepEqual(ids, Array.from({ length: 25 }, (_, k) => k + 1));
      assert.match(r.body, new RegExp(`href="/builder/sql\\?schema=${env.schema}&amp;sql=select\\+\\*%0A\\+\\+from\\+%22Aneh\\+Nama%22"`));
      const denied = await b.get(`/builder/objects/${env.schema}/${await oidOf('tanpa_hak')}?tab=data`);
      assert.equal(denied.statusCode, 200);
      assert.match(denied.body, /permission denied for table tanpa_hak/);
      // the SQL Commands link fills the editor without running it
      const s = await b.get(`/builder/sql?schema=${env.schema}&sql=${encodeURIComponent('select 1 as satu')}`);
      assert.match(s.body, /data-ctrl-enter autofocus>select 1 as satu<\/textarea>/);
      assert.doesNotMatch(s.body, /id="sql-rows"/);
   });

   test('view, sequence, function and procedure pages', async () => {
      const b = await devLogin();
      const v = await b.get(`/builder/objects/${env.schema}/${await oidOf('v_karyawan_aktif')}`);
      assert.match(v.body, /<span class="r-badge r-badge--info">View<\/span>/);
      assert.match(v.body, /Kolom <span class="r-badge">3<\/span>/);
      assert.doesNotMatch(v.body, /tab=indexes/);
      const sq = await b.get(`/builder/objects/${env.schema}/${await oidOf('no_surat')}`);
      assert.match(text(sq.body), /Mulai 100 Langkah 5/);
      assert.match(text(sq.body), /Nilai terakhir \(belum dipakai\)/);
      const idSeq = (await listObjects(env.pool, env.schema)).find(o => o.kind === 'sequence' && o.name.startsWith('karyawan_empno'))!;
      const ids = await b.get(`/builder/objects/${env.schema}/${idSeq.oid}?tab=ddl`);
      assert.match(ids.body, /dikelola oleh kolom identity/);
      const f = await b.get(`/builder/objects/${env.schema}/${await oidOf('gaji_tahunan(int)', 'pg_proc')}`);
      assert.match(f.body, /<h1[^>]*>gaji_tahunan\(p_empno integer\)<\/h1>/);
      assert.match(text(f.body), /Mengembalikan numeric Bahasa sql Volatilitas stable/);
      const p = await b.get(`/builder/objects/${env.schema}/${await oidOf('tutup_buku()', 'pg_proc')}?tab=ddl`);
      assert.match(p.body, /CREATE OR REPLACE PROCEDURE/);
      assert.doesNotMatch(text(p.body), /Mengembalikan/);
   });

   test('"Buat halaman dari tabel ini": apps with this parsing schema, the app wizard; the wizards preselect the table', async () => {
      const b = await devLogin();
      const dep = await oidOf('departemen');
      const r = await b.get(`/builder/objects/${env.schema}/${dep}`);
      assert.match(r.body, /Wizard akan membuat <strong>Report \+ form<\/strong>\.<\/p>/);
      assert.match(r.body, new RegExp(`<form class="r-obj__pick" method="get" action="/builder/objects/${env.schema}/${dep}/page">`));
      assert.match(r.body, /<input type="hidden" name="kind" value="report_form">/);
      assert.match(r.body, /<option value="emp">[^<]+ \(emp\)<\/option>/);
      assert.match(r.body, new RegExp(`href="/builder/apps/new\\?schema=${env.schema}&amp;tables=departemen"`));
      // the choice leads into that app's page wizard with the table; an unknown app, or another schema, back to the table
      const go = await b.get(`/builder/objects/${env.schema}/${dep}/page?kind=report_form&app=emp`);
      assert.equal(go.statusCode, 303);
      assert.equal(go.headers.location, '/builder/apps/emp/pages/new?kind=report_form&table=departemen');
      const bad = await b.get(`/builder/objects/${env.schema}/${dep}/page?kind=report_form&app=tidak-ada`);
      assert.equal(bad.headers.location, `/builder/objects/${env.schema}/${dep}`);
      const seqPage = await b.get(`/builder/objects/${env.schema}/${await oidOf('no_surat')}/page?app=emp`);
      assert.equal(seqPage.headers.location, `/builder/objects/${env.schema}/${await oidOf('no_surat')}`);
      const rpx = await b.get(`/builder/objects/rpx/1/page?app=emp`);
      assert.equal(rpx.headers.location, '/builder/objects');
      const w = await b.get(`/builder/apps/emp/pages/new?kind=report_form&table=departemen`);
      assert.match(w.body, /<option value="departemen"[^>]* selected>/);
      const a = await b.get(`/builder/apps/new?schema=${env.schema}&tables=departemen&tables=tidak_ada`);
      assert.match(a.body, /name="tables" value="departemen" id="[^"]+" checked/);
      // a table whose key has no default: report only, with the reason
      const j = await b.get(`/builder/objects/${env.schema}/${await oidOf('jabatan')}`);
      assert.match(j.body, /Wizard akan membuat <strong>Report saja<\/strong>\. Primary key/);
      // a view: report only
      const v = await b.get(`/builder/objects/${env.schema}/${await oidOf('v_karyawan_aktif')}`);
      assert.match(v.body, /Report saja/);
      assert.match(v.body, /<input type="hidden" name="kind" value="report">/);
      const wv = await b.get(`/builder/apps/emp/pages/new?kind=report_form&table=v_karyawan_aktif`);
      assert.match(wv.body, /name="kind" value="report"[^>]* checked/);
      // a sequence offers nothing to build
      const sq = await b.get(`/builder/objects/${env.schema}/${await oidOf('no_surat')}`);
      assert.doesNotMatch(sq.body, /Buat halaman/);
   });

   test('security: other schemas and unknown oids are 404, including rpx and another workspace', async () => {
      const b = await devLogin();
      const rpxOid = Number((await env.pool.query(`select 'rpx.app_users'::regclass::oid::int as o`)).rows[0].o);
      for (const url of [`/builder/objects/rpx/${rpxOid}`, `/builder/objects/${env.schema}/${rpxOid}`, `/builder/objects/${env.schema}/999999999`,
         `/builder/objects/${env.schema}/abc`, `/builder/objects/pg_catalog/1259`]) {
         const r = await b.get(url);
         assert.equal(r.statusCode, 404, url);
      }
      await createWorkspace(env.pool, `${env.ws}b`, [`${env.ws}b_app`]);
      await env.pool.query(`create table ${env.ws}b_app.rahasia (id int)`);
      const o = Number((await env.pool.query(`select '${env.ws}b_app.rahasia'::regclass::oid::int as o`)).rows[0].o);
      assert.equal((await b.get(`/builder/objects/${env.ws}b_app/${o}`)).statusCode, 404);
      const list = await b.get(`/builder/objects?schema=${env.ws}b_app`);
      assert.doesNotMatch(list.body, /rahasia/);
      await env.pool.query(`drop schema ${env.ws}b_app cascade; drop owned by ws_${env.ws}b; drop role if exists ws_${env.ws}b`).catch(() => {});
   });
});
