import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { quoteIdent } from '../engine/db.ts';
import { attrIf, html, raw, type SafeHtml } from '../engine/html.ts';
import { HttpError } from '../engine/runtime.ts';
import { alert, icon } from '../engine/templates.ts';
import { listTables, type TableInfo } from './introspect.ts';
import type { BuilderContext } from './routes.ts';
import type { DevSession } from './session.ts';
import { resultHtml, runSql, workspace, type Ws } from './sql.ts';
import { appUrl, shell } from './views.ts';

// Object Browser (padanan APEX SQL Workshop > Object Browser): the tables, views, functions and sequences of the
// workspace's schemas, read from the PostgreSQL catalog.
//
// - Only the workspace's own schemas (rpx.workspace_schemas) are shown; another schema answers 404.
// - Objects are addressed by schema and oid, so overloaded functions each have their own page.
// - Structure (columns, indexes, constraints, DDL) comes from the catalog; it is read-only. Sample rows are read as the
//   workspace role (the same connection as SQL Commands), so they show exactly what application code may see.
// - Members of extensions are left out (they are not the developer's objects).

const INT = new Intl.NumberFormat('id-ID');
export const SAMPLE_ROWS = 25;

export type ObjKind = 'table' | 'view' | 'mview' | 'function' | 'procedure' | 'sequence';
export const KIND_LABEL: Record<ObjKind, string> = {
   table: 'Tabel', view: 'View', mview: 'Materialized view', function: 'Fungsi', procedure: 'Prosedur', sequence: 'Sequence',
};
const KIND_ICON: Record<ObjKind, string> = {
   table: 'table', view: 'eye', mview: 'eye', function: 'square-function', procedure: 'square-function', sequence: 'hash',
};

export interface ObjRow { oid: number; name: string; kind: ObjKind; comment: string | null; rows: number | null; args: string | null; owner: string | null }

/** every object of the schema, by name (functions with their arguments) */
export async function listObjects(pool: pg.Pool, schema: string): Promise<ObjRow[]> {
   const r = await pool.query(
      `select c.oid::int as oid, c.relname as name
            , case c.relkind when 'r' then 'table' when 'p' then 'table' when 'v' then 'view' when 'm' then 'mview' else 'sequence' end as kind
            , obj_description(c.oid, 'pg_class') as comment
            , case when c.relkind in ('r', 'p', 'm') and c.reltuples >= 0 then c.reltuples::bigint end as rows
            , null::text as args
            , (select d.refobjid::regclass::text || '.' || a.attname from pg_depend d join pg_attribute a on a.attrelid = d.refobjid and a.attnum = d.refobjsubid
                where c.relkind = 'S' and d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype in ('a', 'i') limit 1) as owner
         from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = $1 and c.relkind in ('r', 'p', 'v', 'm', 'S') and not c.relispartition
          and not exists (select 1 from pg_depend e where e.classid = 'pg_class'::regclass and e.objid = c.oid and e.deptype = 'e')
       union all
       select p.oid::int, p.proname, case p.prokind when 'p' then 'procedure' else 'function' end
            , obj_description(p.oid, 'pg_proc'), null, pg_get_function_identity_arguments(p.oid), null
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = $1 and p.prokind in ('f', 'p')
          and not exists (select 1 from pg_depend e where e.classid = 'pg_proc'::regclass and e.objid = p.oid and e.deptype = 'e')
        order by 2, 1`, [schema]);
   return r.rows.map(x => ({ ...x, rows: x.rows === null ? null : Number(x.rows) }));
}

export interface ColumnRow {
   num: number; name: string; type: string; notNull: boolean; default: string | null;
   identity: '' | 'a' | 'd'; generated: '' | 's'; comment: string | null; pk: boolean; fk: string | null;
}
export interface IndexRow { name: string; def: string; unique: boolean; primary: boolean; constraint: string | null }
export interface ConstraintRow { name: string; type: string; def: string }
export interface RefRow { name: string; table: string; def: string }
export interface TriggerRow { name: string; def: string }
export interface RelDetail {
   oid: number; schema: string; name: string; kind: 'table' | 'view' | 'mview'; partitioned: boolean; comment: string | null;
   rows: number | null; size: number | null; owner: string;
   columns: ColumnRow[]; indexes: IndexRow[]; constraints: ConstraintRow[]; referencedBy: RefRow[]; triggers: TriggerRow[];
   viewDef: string | null; partKey: string | null;
}
export interface SeqDetail {
   oid: number; schema: string; name: string; type: string; start: string; increment: string; min: string; max: string;
   cache: string; cycle: boolean; last: string | null; owner: string | null; ownerKind: 'a' | 'i' | null; comment: string | null;
}
export interface FnDetail {
   oid: number; schema: string; name: string; kind: 'function' | 'procedure'; args: string; result: string | null;
   language: string; volatility: string; securityDefiner: boolean; comment: string | null; def: string;
}
export type ObjDetail = { kind: 'table'; rel: RelDetail } | { kind: 'view'; rel: RelDetail } | { kind: 'mview'; rel: RelDetail }
   | { kind: 'sequence'; seq: SeqDetail } | { kind: 'function'; fn: FnDetail } | { kind: 'procedure'; fn: FnDetail };

/** the object with this oid in this schema, or null */
export async function objectDetail(pool: pg.Pool, schema: string, oid: number): Promise<ObjDetail | null> {
   const rel = (await pool.query(
      `select c.oid::int as oid, c.relname as name, c.relkind::text as relkind, obj_description(c.oid, 'pg_class') as comment
            , case when c.reltuples >= 0 then c.reltuples::bigint end as rows
            , case when c.relkind in ('r', 'p', 'm') then pg_total_relation_size(c.oid) end as size
            , pg_get_userbyid(c.relowner) as owner
         from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = $1 and c.oid = $2 and c.relkind in ('r', 'p', 'v', 'm', 'S')`, [schema, oid])).rows[0];
   if (rel) {
      if (rel.relkind === 'S') return { kind: 'sequence', seq: await sequenceDetail(pool, schema, rel) };
      const d = await relationDetail(pool, schema, rel);
      return { kind: d.kind, rel: d } as ObjDetail;
   }
   const fn = (await pool.query(
      `select p.oid::int as oid, p.proname as name, p.prokind::text as prokind, pg_get_function_identity_arguments(p.oid) as args
            , case when p.prokind = 'f' then pg_get_function_result(p.oid) end as result, l.lanname as language
            , p.provolatile::text as volatility, p.prosecdef as secdef, obj_description(p.oid, 'pg_proc') as comment
            , pg_get_functiondef(p.oid) as def
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace join pg_language l on l.oid = p.prolang
        where n.nspname = $1 and p.oid = $2 and p.prokind in ('f', 'p')`, [schema, oid])).rows[0];
   if (!fn) return null;
   const kind = fn.prokind === 'p' ? 'procedure' as const : 'function' as const;
   return {
      kind, fn: {
         oid: fn.oid, schema, name: fn.name, kind, args: fn.args, result: fn.result, language: fn.language,
         volatility: ({ i: 'immutable', s: 'stable', v: 'volatile' } as Record<string, string>)[fn.volatility] ?? fn.volatility,
         securityDefiner: fn.secdef, comment: fn.comment, def: fn.def,
      },
   };
}

async function relationDetail(pool: pg.Pool, schema: string, rel: { oid: number; name: string; relkind: string; comment: string | null; rows: string | null; size: string | null; owner: string }): Promise<RelDetail> {
   const oid = rel.oid;
   const cols = (await pool.query(
      `select a.attnum::int as num, a.attname as name, format_type(a.atttypid, a.atttypmod) as type, a.attnotnull as not_null
            , pg_get_expr(d.adbin, d.adrelid) as def, a.attidentity::text as identity, a.attgenerated::text as generated
            , col_description(a.attrelid, a.attnum) as comment
         from pg_attribute a left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
        where a.attrelid = $1 and a.attnum > 0 and not a.attisdropped order by a.attnum`, [oid])).rows;
   const cons = (await pool.query(
      `select con.conname as name, con.contype::text as type, pg_get_constraintdef(con.oid, true) as def, con.conkey as keys
            , case when con.contype = 'f' then con.confrelid::regclass::text end as ref
            , (select array_agg(a.attname::text order by k.i) from unnest(con.confkey) with ordinality k(n, i)
                 join pg_attribute a on a.attrelid = con.confrelid and a.attnum = k.n) as ref_cols
         from pg_constraint con
        where con.conrelid = $1 and con.contype in ('p', 'u', 'f', 'c', 'x')
        order by position(con.contype::text in 'pufcx'), con.conname`, [oid])).rows;
   const idx = (await pool.query(
      `select ic.relname as name, pg_get_indexdef(i.indexrelid) as def, i.indisunique as uniq, i.indisprimary as prim
            , (select con.conname from pg_constraint con where con.conindid = i.indexrelid and con.conrelid = i.indrelid) as con
         from pg_index i join pg_class ic on ic.oid = i.indexrelid
        where i.indrelid = $1 order by i.indisprimary desc, ic.relname`, [oid])).rows;
   const refs = (await pool.query(
      `select con.conname as name, con.conrelid::regclass::text as table, pg_get_constraintdef(con.oid, true) as def
         from pg_constraint con where con.confrelid = $1 and con.contype = 'f' order by 2, 1`, [oid])).rows;
   const trg = (await pool.query(
      `select tgname as name, pg_get_triggerdef(oid, true) as def from pg_trigger where tgrelid = $1 and not tgisinternal order by 1`, [oid])).rows;
   const extra = (await pool.query(
      `select case when c.relkind in ('v', 'm') then pg_get_viewdef(c.oid, true) end as view_def
            , case when c.relkind = 'p' then pg_get_partkeydef(c.oid) end as part_key
         from pg_class c where c.oid = $1`, [oid])).rows[0];
   const pkCols = new Set<number>();
   const fkOf = new Map<number, string>();
   for (const c of cons) {
      const keys: number[] = c.keys ?? [];
      if (c.type === 'p') keys.forEach(k => pkCols.add(k));
      if (c.type === 'f' && keys.length === 1) fkOf.set(keys[0]!, `${c.ref}.${(c.ref_cols ?? [])[0] ?? ''}`);
   }
   const kind = rel.relkind === 'v' ? 'view' : rel.relkind === 'm' ? 'mview' : 'table';
   return {
      oid, schema, name: rel.name, kind, partitioned: rel.relkind === 'p', comment: rel.comment,
      rows: rel.rows === null ? null : Number(rel.rows), size: rel.size === null ? null : Number(rel.size), owner: rel.owner,
      columns: cols.map((c: Record<string, any>) => ({
         num: c.num, name: c.name, type: c.type, notNull: c.not_null, default: c.def, identity: c.identity, generated: c.generated,
         comment: c.comment, pk: pkCols.has(c.num), fk: fkOf.get(c.num) ?? null,
      })),
      indexes: idx.map((i: Record<string, any>) => ({ name: i.name, def: i.def, unique: i.uniq, primary: i.prim, constraint: i.con })),
      constraints: cons.map((c: Record<string, any>) => ({ name: c.name, type: c.type, def: c.def })),
      referencedBy: refs, triggers: trg, viewDef: extra?.view_def ?? null, partKey: extra?.part_key ?? null,
   };
}

async function sequenceDetail(pool: pg.Pool, schema: string, rel: { oid: number; name: string; comment: string | null }): Promise<SeqDetail> {
   const s = (await pool.query(
      `select format_type(s.seqtypid, null) as type, s.seqstart::text as start, s.seqincrement::text as inc, s.seqmin::text as min
            , s.seqmax::text as max, s.seqcache::text as cache, s.seqcycle as cycle
            , (select ps.last_value::text from pg_sequences ps where ps.schemaname = $2 and ps.sequencename = c.relname) as last
            , (select d.refobjid::regclass::text || '.' || quote_ident(a.attname) from pg_depend d
                 join pg_attribute a on a.attrelid = d.refobjid and a.attnum = d.refobjsubid
                where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype in ('a', 'i') limit 1) as owner
            , (select d.deptype::text from pg_depend d where d.classid = 'pg_class'::regclass and d.objid = c.oid
                 and d.refobjsubid > 0 and d.deptype in ('a', 'i') limit 1) as owner_kind
         from pg_sequence s join pg_class c on c.oid = s.seqrelid where s.seqrelid = $1`, [rel.oid, schema])).rows[0];
   return {
      oid: rel.oid, schema, name: rel.name, type: s.type, start: s.start, increment: s.inc, min: s.min, max: s.max, cache: s.cache,
      cycle: s.cycle, last: s.last, owner: s.owner, ownerKind: s.owner_kind, comment: rel.comment,
   };
}

const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;
const qname = (schema: string, name: string) => `${quoteIdent(schema)}.${quoteIdent(name)}`;

/** CREATE statements that rebuild the object (read from the catalog; for reading and copying, not a dump) */
export function ddlOf(d: ObjDetail): string {
   if (d.kind === 'function' || d.kind === 'procedure') {
      const f = d.fn;
      const c = f.comment ? `\n\ncomment on ${f.kind} ${qname(f.schema, f.name)}(${f.args}) is ${lit(f.comment)};` : '';
      return `${f.def.trimEnd()};${c}\n`;
   }
   if (d.kind === 'sequence') {
      const s = d.seq;
      if (s.ownerKind === 'i') return `-- Sequence ini dibuat dan dikelola oleh kolom identity ${s.owner}.\n-- Lihat DDL tabelnya; nilainya diubah dengan ALTER TABLE ... ALTER COLUMN ... RESTART.\n`;
      const lines = [`create sequence ${qname(s.schema, s.name)}`, `   as ${s.type}`, `   increment by ${s.increment}`, `   minvalue ${s.min}`,
         `   maxvalue ${s.max}`, `   start with ${s.start}`, `   cache ${s.cache}`, `   ${s.cycle ? 'cycle' : 'no cycle'};`];
      if (s.owner) lines.push('', `alter sequence ${qname(s.schema, s.name)} owned by ${s.owner};`);
      if (s.comment) lines.push('', `comment on sequence ${qname(s.schema, s.name)} is ${lit(s.comment)};`);
      return `${lines.join('\n')}\n`;
   }
   const r = d.rel;
   const name = qname(r.schema, r.name);
   const comments: string[] = [];
   const kindWord = r.kind === 'table' ? 'table' : r.kind === 'view' ? 'view' : 'materialized view';
   if (r.comment) comments.push(`comment on ${kindWord} ${name} is ${lit(r.comment)};`);
   for (const c of r.columns) if (c.comment) comments.push(`comment on column ${name}.${quoteIdent(c.name)} is ${lit(c.comment)};`);
   const tail = comments.length ? `\n\n${comments.join('\n')}` : '';
   if (r.kind !== 'table') {
      const body = (r.viewDef ?? '').trim().replace(/;\s*$/, '');
      return r.kind === 'view'
         ? `create or replace view ${name} as\n${body};${tail}\n`
         : `create materialized view ${name} as\n${body}\nwith data;${tail}\n`;
   }
   const parts = r.columns.map(c => {
      let s = `   ${quoteIdent(c.name)} ${c.type}`;
      if (c.identity) s += ` generated ${c.identity === 'a' ? 'always' : 'by default'} as identity`;
      else if (c.generated === 's') s += ` generated always as (${c.default}) stored`;
      else if (c.default !== null) s += ` default ${c.default}`;
      if (c.notNull && !c.pk) s += ' not null';
      return s;
   });
   for (const c of r.constraints) parts.push(`   constraint ${quoteIdent(c.name)} ${c.def}`);
   let out = `create table ${name} (\n${parts.join(',\n')}\n)${r.partKey ? ` partition by ${r.partKey}` : ''};`;
   const idx = r.indexes.filter(i => !i.constraint).map(i => `${i.def};`);
   if (idx.length) out += `\n\n${idx.join('\n')}`;
   if (r.triggers.length) out += `\n\n${r.triggers.map(t => `${t.def};`).join('\n')}`;
   return `${out}${tail}\n`;
}

const CONSTRAINT_LABEL: Record<string, string> = { p: 'Primary key', u: 'Unique', f: 'Foreign key', c: 'Check', x: 'Exclusion' };

// ---------------------------------------------------------------- routes

const OID = /^\d{1,10}$/;
type Tab = 'columns' | 'data' | 'indexes' | 'constraints' | 'ddl' | 'detail';

export function registerObjects(app: FastifyInstance, { pool, send, dev }: BuilderContext): void {
   app.get('/builder/objects', async (req, reply) => {
      const s = await dev(req, reply);
      if (!s) return reply;
      const w = await workspace(pool, s);
      const q = req.query as Record<string, string>;
      const schema = w.schemas.includes(q.schema ?? '') ? q.schema! : (w.schemas[0] ?? '');
      const type = (q.type in KIND_LABEL ? q.type : '') as ObjKind | '';
      const search = typeof q.q === 'string' ? q.q.trim().slice(0, 100) : '';
      const all = schema ? await listObjects(pool, schema) : [];
      const needle = search.toLowerCase();
      const shown = all.filter(o => (!type || o.kind === type) && (!needle || o.name.toLowerCase().includes(needle)));
      return send(reply, listView(s, w, { schema, type, search }, all, shown));
   });

   // "Tambah halaman" from a table page: into the chosen application's page wizard, with the table chosen
   app.get('/builder/objects/:schema/:oid/page', async (req, reply) => {
      const s = await dev(req, reply);
      if (!s) return reply;
      const w = await workspace(pool, s);
      const p = req.params as { schema: string; oid: string };
      const q = req.query as Record<string, string>;
      const back = `/builder/objects/${encodeURIComponent(p.schema)}/${OID.test(p.oid) ? p.oid : ''}`;
      if (!w.schemas.includes(p.schema) || !OID.test(p.oid)) return reply.redirect('/builder/objects', 303);
      const d = await objectDetail(pool, p.schema, Number(p.oid));
      const app = (await pool.query('select alias from rpx.applications where workspace_id = $1 and alias = $2 and parsing_schema = $3',
         [s.workspaceId, q.app ?? '', p.schema])).rows[0];
      if (!d || !(d.kind === 'table' || d.kind === 'view' || d.kind === 'mview') || !app) return reply.redirect(back, 303);
      const kind = q.kind === 'report' ? 'report' : 'report_form';
      return reply.redirect(`${appUrl(app.alias)}/pages/new?${new URLSearchParams({ kind, table: d.rel.name }).toString()}`, 303);
   });

   app.get('/builder/objects/:schema/:oid', async (req, reply) => {
      const s = await dev(req, reply);
      if (!s) return reply;
      const w = await workspace(pool, s);
      const p = req.params as { schema: string; oid: string };
      const notFound = () => new HttpError(404, 'Objek tidak ditemukan', `Tidak ada objek ini di skema workspace ${s.workspace}.`);
      if (!w.schemas.includes(p.schema) || !OID.test(p.oid)) throw notFound();
      const d = await objectDetail(pool, p.schema, Number(p.oid));
      if (!d) throw notFound();
      const tabs = tabsOf(d);
      const q = req.query as Record<string, string>;
      const tab = (tabs.some(t => t.id === q.tab) ? q.tab : tabs[0]!.id) as Tab;
      let data: SafeHtml | null = null;
      let build: { table: TableInfo | null; apps: { alias: string; name: string }[] } | null = null;
      if (d.kind === 'table' || d.kind === 'view' || d.kind === 'mview') {
         if (tab === 'data') data = await sampleHtml(pool, w, d.rel);
         const tables = await listTables(pool, p.schema, w.role);
         const apps = (await pool.query('select alias, name from rpx.applications where workspace_id = $1 and parsing_schema = $2 order by name',
            [s.workspaceId, p.schema])).rows;
         build = { table: tables.find(t => t.name === d.rel.name) ?? null, apps };
      }
      return send(reply, detailView(s, w, d, tabs, tab, data, build));
   });
}

async function sampleHtml(pool: pg.Pool, w: Ws, r: RelDetail): Promise<SafeHtml> {
   const pk = r.columns.filter(c => c.pk).map(c => quoteIdent(c.name));
   const sql = `select * from ${qname(r.schema, r.name)}${pk.length ? ` order by ${pk.join(', ')}` : ''}`;
   const res = await runSql(pool, w.role, r.schema, sql, { commit: false, limit: SAMPLE_ROWS, queryOnly: true });
   return resultHtml(res, { more: 'Buka di SQL Commands untuk melihat lebih banyak.' });
}

function tabsOf(d: ObjDetail): { id: Tab; label: string; count?: number }[] {
   if (d.kind === 'table') {
      const r = d.rel;
      return [{ id: 'columns', label: 'Kolom', count: r.columns.length }, { id: 'data', label: 'Data' },
         { id: 'indexes', label: 'Index', count: r.indexes.length }, { id: 'constraints', label: 'Constraint', count: r.constraints.length + r.referencedBy.length },
         { id: 'ddl', label: 'DDL' }];
   }
   if (d.kind === 'view' || d.kind === 'mview') {
      const tabs: { id: Tab; label: string; count?: number }[] = [{ id: 'columns', label: 'Kolom', count: d.rel.columns.length }, { id: 'data', label: 'Data' }];
      if (d.kind === 'mview') tabs.push({ id: 'indexes', label: 'Index', count: d.rel.indexes.length });
      tabs.push({ id: 'ddl', label: 'DDL' });
      return tabs;
   }
   return [{ id: 'detail', label: 'Rincian' }, { id: 'ddl', label: 'DDL' }];
}

// ---------------------------------------------------------------- views

const region = (id: string, title: string, content: SafeHtml, flush = false, actions?: SafeHtml) => html`<section class="r-region" aria-labelledby="${id}-title">
  <div class="r-region__header"><h2 class="r-region__title" id="${id}-title">${title}</h2>${actions ? html`<div class="r-region__actions">${actions}</div>` : ''}</div>
  <div class="r-region__body${flush ? ' r-region__body--flush' : ''}">${content}</div>
</section>`;

const objUrl = (schema: string, oid: number, tab?: string) =>
   `/builder/objects/${encodeURIComponent(schema)}/${oid}${tab ? `?tab=${tab}` : ''}`;
const sqlUrl = (schema: string, sql: string) => `/builder/sql?${new URLSearchParams({ schema, sql })}`;
const size = (n: number | null) => n === null ? '—' : n < 1024 * 1024 ? `${INT.format(Math.ceil(n / 1024))} KB` : `${new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 }).format(n / 1024 / 1024)} MB`;

function listView(dev: DevSession, w: Ws, f: { schema: string; type: ObjKind | ''; search: string }, all: ObjRow[], shown: ObjRow[]): SafeHtml {
   if (!w.schemas.length) {
      return shell({ dev, section: 'objects', title: 'Object Browser',
         body: alert('warning', 'Workspace ini belum punya skema', html`<p class="r-help">Tambahkan skema dengan <span class="r-mono">npm run rpx -- ws create</span>.</p>`) });
   }
   const counts = new Map<ObjKind, number>();
   for (const o of all) counts.set(o.kind, (counts.get(o.kind) ?? 0) + 1);
   const filter = html`<form class="r-region" method="get" action="/builder/objects" role="search" aria-labelledby="obj-filter-title">
  <div class="r-region__header"><h2 class="r-region__title" id="obj-filter-title">Saring</h2></div>
  <div class="r-region__body"><div class="r-form">
    <div class="r-field r-col-4"><label class="r-label" for="obj-schema">Skema</label>
      <select class="r-input" id="obj-schema" name="schema" data-autosubmit>${w.schemas.map(x => html`<option value="${x}"${attrIf('selected', x === f.schema)}>${x}</option>`)}</select></div>
    <div class="r-field r-col-4"><label class="r-label" for="obj-type">Jenis</label>
      <select class="r-input" id="obj-type" name="type" data-autosubmit><option value="">Semua (${INT.format(all.length)})</option>
      ${(Object.keys(KIND_LABEL) as ObjKind[]).filter(k => counts.has(k)).map(k => html`<option value="${k}"${attrIf('selected', k === f.type)}>${KIND_LABEL[k]} (${INT.format(counts.get(k)!)})</option>`)}</select></div>
    <div class="r-field r-col-4"><label class="r-label" for="obj-q">Nama berisi</label>
      <input class="r-input" type="search" id="obj-q" name="q" value="${f.search}" autocomplete="off" spellcheck="false"></div>
  </div></div>
  <div class="r-region__footer"><button type="submit" class="r-btn">${icon('search')} Tampilkan</button>
    ${f.type || f.search ? html`<a class="r-btn r-btn--ghost" href="/builder/objects?${new URLSearchParams({ schema: f.schema }).toString()}">Atur ulang</a>` : ''}</div>
</form>`;
   const rows = shown.length
      ? html`<div class="r-table-wrap" tabindex="0" role="group" aria-label="Objek di skema ${f.schema}"><table class="r-table r-table--compact" id="obj-list">
          <caption class="r-sr-only">Objek di skema ${f.schema}</caption>
          <thead><tr><th scope="col">Nama</th><th scope="col">Jenis</th><th scope="col" class="r-num">Perkiraan baris</th><th scope="col">Keterangan</th></tr></thead>
          <tbody>${shown.map(o => html`<tr>
            <td><a class="r-mono r-obj__link" href="${objUrl(f.schema, o.oid)}">${icon(KIND_ICON[o.kind])} ${o.name}${o.args !== null ? `(${o.args})` : ''}</a></td>
            <td>${KIND_LABEL[o.kind]}${o.owner ? html` <span class="r-muted">· milik ${o.owner}</span>` : ''}</td>
            <td class="r-num">${o.rows !== null ? INT.format(o.rows) : o.kind === 'table' || o.kind === 'mview' ? html`<span class="r-muted">belum dianalisis</span>` : ''}</td>
            <td>${o.comment ?? ''}</td></tr>`)}</tbody></table></div>`
      : all.length
         ? html`<div class="r-empty"><p class="r-empty__title">Tidak ada yang cocok</p><p class="r-help">Ubah jenis atau nama yang dicari.</p></div>`
         : html`<div class="r-empty"><p class="r-empty__title">Skema ini belum punya objek</p>
             <p class="r-help">Buat tabel lewat <a href="${sqlUrl(f.schema, 'create table contoh (\n   id   integer generated always as identity primary key,\n   nama varchar(100) not null\n)')}">SQL Commands</a> atau psql.</p></div>`;
   const status = html`<p class="r-help r-sql__status" role="status">${INT.format(shown.length)} dari ${INT.format(all.length)} objek di <span class="r-mono">${f.schema}</span>. Perkiraan baris dari statistik PostgreSQL; tabel yang baru dibuat atau jarang berubah tertulis <em>belum dianalisis</em> sampai PostgreSQL menjalankan <span class="r-mono">analyze</span> (otomatis, atau oleh pemilik tabel). Jumlah persisnya: tab <strong>Data</strong> atau <span class="r-mono">select count(*)</span> di SQL Commands.</p>`;
   return shell({ dev, section: 'objects', title: 'Object Browser', body: html`${filter}${region('obj-list', 'Objek', html`${status}${rows}`, shown.length > 0)}` });
}

function detailView(dev: DevSession, w: Ws, d: ObjDetail, tabs: { id: Tab; label: string; count?: number }[], tab: Tab,
   data: SafeHtml | null, build: { table: TableInfo | null; apps: { alias: string; name: string }[] } | null): SafeHtml {
   const schema = d.kind === 'sequence' ? d.seq.schema : d.kind === 'function' || d.kind === 'procedure' ? d.fn.schema : d.rel.schema;
   const oid = d.kind === 'sequence' ? d.seq.oid : d.kind === 'function' || d.kind === 'procedure' ? d.fn.oid : d.rel.oid;
   const name = d.kind === 'sequence' ? d.seq.name : d.kind === 'function' || d.kind === 'procedure' ? `${d.fn.name}(${d.fn.args})` : d.rel.name;
   const comment = d.kind === 'sequence' ? d.seq.comment : d.kind === 'function' || d.kind === 'procedure' ? d.fn.comment : d.rel.comment;
   const nav = html`<nav class="r-page-tabs r-page-tabs--scroll" aria-label="Bagian objek">${tabs.map(t =>
      html`<a class="r-page-tabs__tab" href="${objUrl(schema, oid, t.id)}"${t.id === tab ? raw(' aria-current="page"') : ''}>${t.label}${t.count !== undefined ? html` <span class="r-badge">${INT.format(t.count)}</span>` : ''}</a>`)}</nav>`;
   const summary = html`<p class="r-help r-obj__summary"><span class="r-badge r-badge--info">${KIND_LABEL[d.kind]}</span>
     di skema <span class="r-mono">${schema}</span>${d.kind === 'table' || d.kind === 'mview' ? html`${d.rel.rows === null ? '' : ` · perkiraan ${INT.format(d.rel.rows)} baris`} · ${size(d.rel.size)}` : ''}${d.kind === 'table' && d.rel.partitioned ? ' · dipartisi' : ''}${comment ? html`<br>${comment}` : ''}</p>`;
   let panel: SafeHtml;
   if (tab === 'ddl') {
      panel = region('obj-ddl', 'DDL', html`<p class="r-help">Dibaca dari katalog PostgreSQL. Untuk dibaca dan disalin; bukan pengganti backup.</p>
        <pre class="r-obj__ddl" tabindex="0" aria-label="DDL ${name}">${ddlOf(d)}</pre>`);
   } else if (d.kind === 'sequence') {
      const s = d.seq;
      panel = region('obj-detail', 'Rincian', dl([
         ['Tipe', s.type], ['Nilai terakhir', s.last ?? '(belum dipakai)'], ['Mulai', s.start], ['Langkah', s.increment],
         ['Minimum', s.min], ['Maksimum', s.max], ['Cache', s.cache], ['Berulang (cycle)', s.cycle ? 'ya' : 'tidak'],
         ['Milik', s.owner ? `${s.owner}${s.ownerKind === 'i' ? ' (identity)' : ' (serial)'}` : '—'],
      ]));
   } else if (d.kind === 'function' || d.kind === 'procedure') {
      const f = d.fn;
      panel = region('obj-detail', 'Rincian', dl([
         ['Argumen', f.args || '(tanpa argumen)'], ...(f.result ? [['Mengembalikan', f.result] as [string, string]] : []), ['Bahasa', f.language],
         ['Volatilitas', f.volatility], ['Security definer', f.securityDefiner ? 'ya (berjalan sebagai pemiliknya)' : 'tidak'],
      ]));
   } else {
      const r = d.rel;
      if (tab === 'data') panel = region('obj-data', 'Data', html`<p class="r-help">${INT.format(SAMPLE_ROWS)} baris pertama${r.columns.some(c => c.pk) ? ', urut primary key' : ''}, dibaca sebagai <span class="r-mono">${w.role}</span>.</p>${data ?? ''}`, false,
         html`<a class="r-btn r-btn--sm" href="${sqlUrl(r.schema, `select *\n  from ${quoteIdent(r.name)}`)}">${icon('square-terminal')} Query di SQL Commands</a>`);
      else if (tab === 'indexes') panel = region('obj-idx', 'Index', indexesTable(r), r.indexes.length > 0);
      else if (tab === 'constraints') panel = html`${region('obj-cons', 'Constraint', constraintsTable(r), r.constraints.length > 0)}
        ${r.kind === 'table' ? region('obj-refs', 'Dirujuk oleh', refsTable(r), r.referencedBy.length > 0) : ''}`;
      else panel = region('obj-cols', 'Kolom', columnsTable(r), true);
   }
   const crumbs = [{ label: 'Object Browser', href: `/builder/objects?${new URLSearchParams({ schema }).toString()}` }];
   const body = html`${summary}${build ? buildHtml(schema, oid, d.kind === 'table' || d.kind === 'view' || d.kind === 'mview' ? d.rel.name : '', build) : ''}${nav}${panel}`;
   return shell({ dev, section: 'objects', title: name, crumbs, body });
}

function dl(items: [string, string][]): SafeHtml {
   return html`<dl class="r-obj__dl">${items.map(([k, v]) => html`<div><dt>${k}</dt><dd class="r-mono">${v}</dd></div>`)}</dl>`;
}

function columnsTable(r: RelDetail): SafeHtml {
   const extra = (c: ColumnRow) => c.identity ? `identity (${c.identity === 'a' ? 'always' : 'by default'})`
      : c.generated === 's' ? `dihitung: ${c.default}` : c.default ?? '';
   return html`<div class="r-table-wrap" tabindex="0" role="group" aria-label="Kolom ${r.name}"><table class="r-table r-table--compact" id="obj-columns">
     <caption class="r-sr-only">Kolom ${r.name}</caption>
     <thead><tr><th scope="col" class="r-num">No</th><th scope="col">Nama</th><th scope="col">Tipe</th><th scope="col">Wajib</th><th scope="col">Bawaan</th><th scope="col">Kunci</th><th scope="col">Keterangan</th></tr></thead>
     <tbody>${r.columns.map(c => html`<tr><td class="r-num">${c.num}</td><td class="r-mono">${c.name}</td><td class="r-mono">${c.type}</td>
       <td>${c.notNull ? 'ya' : ''}</td><td class="r-mono r-obj__wrap">${extra(c)}</td>
       <td>${c.pk ? html`<span class="r-badge r-badge--info">PK</span> ` : ''}${c.fk ? html`<span class="r-badge">FK</span> <span class="r-mono">${c.fk}</span>` : ''}</td>
       <td>${c.comment ?? ''}</td></tr>`)}</tbody></table></div>`;
}

function indexesTable(r: RelDetail): SafeHtml {
   if (!r.indexes.length) return html`<div class="r-empty"><p class="r-empty__title">Belum ada index</p></div>`;
   return html`<div class="r-table-wrap" tabindex="0" role="group" aria-label="Index ${r.name}"><table class="r-table r-table--compact" id="obj-indexes">
     <caption class="r-sr-only">Index ${r.name}</caption>
     <thead><tr><th scope="col">Nama</th><th scope="col">Jenis</th><th scope="col">Definisi</th></tr></thead>
     <tbody>${r.indexes.map(i => html`<tr><td class="r-mono">${i.name}</td>
       <td>${i.primary ? 'primary key' : i.unique ? 'unique' : 'biasa'}${i.constraint && !i.primary ? html` <span class="r-muted">(constraint)</span>` : ''}</td>
       <td class="r-mono r-obj__wrap">${i.def.replace(/^CREATE (UNIQUE )?INDEX \S+ ON \S+ /, '')}</td></tr>`)}</tbody></table></div>`;
}

function constraintsTable(r: RelDetail): SafeHtml {
   if (!r.constraints.length) return html`<div class="r-empty"><p class="r-empty__title">Belum ada constraint</p></div>`;
   return html`<div class="r-table-wrap" tabindex="0" role="group" aria-label="Constraint ${r.name}"><table class="r-table r-table--compact" id="obj-constraints">
     <caption class="r-sr-only">Constraint ${r.name}</caption>
     <thead><tr><th scope="col">Nama</th><th scope="col">Jenis</th><th scope="col">Definisi</th></tr></thead>
     <tbody>${r.constraints.map(c => html`<tr><td class="r-mono">${c.name}</td><td>${CONSTRAINT_LABEL[c.type] ?? c.type}</td>
       <td class="r-mono r-obj__wrap">${c.def}</td></tr>`)}</tbody></table></div>`;
}

function refsTable(r: RelDetail): SafeHtml {
   if (!r.referencedBy.length) return html`<div class="r-empty"><p class="r-empty__title">Tidak ada tabel yang merujuk tabel ini</p></div>`;
   return html`<div class="r-table-wrap" tabindex="0" role="group" aria-label="Foreign key ke ${r.name}"><table class="r-table r-table--compact" id="obj-refs">
     <caption class="r-sr-only">Foreign key dari tabel lain ke ${r.name}</caption>
     <thead><tr><th scope="col">Tabel</th><th scope="col">Constraint</th><th scope="col">Definisi</th></tr></thead>
     <tbody>${r.referencedBy.map(x => html`<tr><td class="r-mono">${x.table}</td><td class="r-mono">${x.name}</td><td class="r-mono r-obj__wrap">${x.def}</td></tr>`)}</tbody></table></div>`;
}

/** "Buat halaman dari tabel ini": what the wizards would build, and where */
function buildHtml(schema: string, oid: number, name: string, b: { table: TableInfo | null; apps: { alias: string; name: string }[] }): SafeHtml {
   const t = b.table;
   if (!t || t.build === 'none') {
      return html`<p class="r-help r-obj__build">${icon('info')} Halaman belum bisa dibuat dari objek ini${t?.reason ? html`: ${t.reason}` : '.'}</p>`;
   }
   const what = t.build === 'form' ? 'Report + form' : 'Report saja';
   const kind = t.build === 'form' ? 'report_form' : 'report';
   // one choice of application (a workspace may have many), sent to a small redirect into that app's page wizard
   const pick = b.apps.length ? html`<form class="r-obj__pick" method="get" action="/builder/objects/${encodeURIComponent(schema)}/${oid}/page">
      <input type="hidden" name="kind" value="${kind}">
      <label class="r-label" for="obj-app">Aplikasi</label>
      <select class="r-input" id="obj-app" name="app">${b.apps.map(a => html`<option value="${a.alias}">${a.name} (${a.alias})</option>`)}</select>
      <button type="submit" class="r-btn r-btn--sm r-btn--primary">${icon('plus')} Tambah halaman</button></form>` : html``;
   return html`<section class="r-region r-obj__build" aria-labelledby="obj-build-title">
  <div class="r-region__header"><h2 class="r-region__title" id="obj-build-title">Buat halaman dari ${t.kind === 'view' ? 'view' : 'tabel'} ini</h2></div>
  <div class="r-region__body"><p class="r-help">Wizard akan membuat <strong>${what}</strong>.${t.reason ? html` ${t.reason}` : ''}</p>
    ${pick}<div class="r-obj__actions">
      <a class="r-btn r-btn--sm${b.apps.length ? '' : ' r-btn--primary'}" href="/builder/apps/new?${new URLSearchParams({ schema, tables: name }).toString()}">${icon('plus')} Buat aplikasi dari ${t.kind === 'view' ? 'view' : 'tabel'} ini</a></div>
    ${b.apps.length ? '' : html`<p class="r-help">Belum ada aplikasi dengan skema parsing <span class="r-mono">${schema}</span>.</p>`}</div>
</section>`;
}
