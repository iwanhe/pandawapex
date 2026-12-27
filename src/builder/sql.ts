import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { connectUserCode, quoteIdent } from '../engine/db.ts';
import { toCsv } from '../engine/export.ts';
import { attrIf, html, raw, type SafeHtml } from '../engine/html.ts';
import { alert, icon } from '../engine/templates.ts';
import { pgTime, type BuilderContext } from './routes.ts';
import type { DevSession } from './session.ts';
import { shell, time } from './views.ts';

// SQL Commands (padanan APEX SQL Workshop > SQL Commands): one statement at a time, typed in the builder and run in a
// schema of the developer's workspace.
//
// - It runs on a connection that logs in as the workspace role (connectUserCode), the same role as the workspace's
//   application code: it reaches the workspace's schemas, never rpx.* and never another workspace.
// - Every statement runs in its own transaction, rolled back unless "Simpan perubahan (commit)" is ticked. The result
//   (rows, or what the statement changed) is shown either way, so a DML can be tried first and kept afterwards.
// - One statement per run: it is sent with the extended protocol, which refuses a second one. Transaction control
//   (BEGIN, COMMIT, ROLLBACK, SAVEPOINT, …) is refused: the commit box decides.
// - A query is read through a cursor, so a large table only sends the first rows; other statements are run as they are.
// - Statements are recorded per developer (rpx.sql_history, migration 0020), never their result rows.

export const SQL_MAX_ROWS = 500;
export const SQL_MAX_CSV = 10_000;
const SQL_MAX_LEN = 100_000;
const HISTORY_KEEP = 200;
const HISTORY_SHOWN = 25;
const INT = new Intl.NumberFormat('id-ID');

/** seconds a statement may run, RPX_SQL_TIMEOUT (bawaan 30, 1–600) */
export function sqlTimeout(env: NodeJS.ProcessEnv = process.env): number {
   const n = Number.parseInt(env.RPX_SQL_TIMEOUT ?? '', 10);
   return Number.isFinite(n) && n >= 1 && n <= 600 ? n : 30;
}

const NUMERIC_OIDS = new Set([20, 21, 23, 26, 700, 701, 790, 1700]);
const BYTEA_OID = 17;
/** every value as PostgreSQL's own text, so dates, numbers, json and booleans show as written in SQL */
const RAW_TEXT = { getTypeParser: () => (v: string) => v };

export interface SqlField { name: string; numeric: boolean; bytea: boolean }
export interface SqlResult {
   ok: boolean;
   /** the statement returned rows (a query, or DML with RETURNING) */
   fields: SqlField[] | null;
   rows: (string | null)[][];
   /** there are more rows than were read */
   more: boolean;
   command: string | null;
   rowCount: number | null;
   ms: number;
   committed: boolean;
   /** a query read through a cursor: it changed nothing */
   readOnly: boolean;
   error: { message: string; detail?: string; hint?: string; code?: string; line?: number; column?: number } | null;
}

/** what's left of the statement once comments and blanks before it are skipped (for its first keyword) */
function head(sql: string): string {
   let s = sql;
   for (;;) {
      const t = s.replace(/^\s+/, '');
      if (t.startsWith('--')) { const nl = t.indexOf('\n'); s = nl < 0 ? '' : t.slice(nl + 1); continue; }
      if (t.startsWith('/*')) { const end = t.indexOf('*/'); s = end < 0 ? '' : t.slice(end + 2); continue; }
      return t;
   }
}

const TX_CONTROL = /^(begin|start\s+transaction|commit|end|rollback|abort|savepoint|release|prepare\s+transaction|set\s+transaction|set\s+session\s+characteristics|set\s+(session\s+|local\s+)?role|reset\s+role|set\s+(session\s+|local\s+)?session\s+authorization|reset\s+session\s+authorization|discard|vacuum|checkpoint|listen|unlisten|notify)\b/i;
const QUERY = /^(select|with|values|table)\b/i;

/** the reason a statement is not run, or null */
export function refusal(sql: string): string | null {
   if (!head(sql).trim()) return 'Tulis satu perintah SQL dulu.';
   if (sql.length > SQL_MAX_LEN) return `Perintah terlalu panjang (paling banyak ${INT.format(SQL_MAX_LEN)} karakter).`;
   const m = TX_CONTROL.exec(head(sql));
   if (!m) return null;
   const word = m[0].replace(/\s+/g, ' ').toUpperCase();
   if (/role|authorization/i.test(word)) return `${word} tidak dijalankan di SQL Commands: perintah selalu berjalan sebagai role workspace.`;
   if (/^(vacuum|checkpoint|listen|unlisten|notify|discard)/i.test(word)) return `${word} tidak dijalankan di SQL Commands: perintah ini tidak bisa berjalan di dalam transaksi.`;
   return `${word} tidak dijalankan di SQL Commands: setiap perintah sudah berjalan dalam transaksi sendiri. Centang "Simpan perubahan (commit)" untuk menyimpan perubahannya.`;
}

/** the statement as sent: trailing semicolons and blanks removed (the start is kept, so error positions still match) */
const statementOf = (sql: string) => sql.replace(/[\s;]+$/, '');

function where(sql: string, position: number): { line: number; column: number } {
   const before = sql.slice(0, Math.max(0, position - 1));
   const lines = before.split('\n');
   return { line: lines.length, column: lines[lines.length - 1]!.length + 1 };
}

/**
 * Runs one statement as the workspace role in `schema`, in a transaction that is committed only when asked.
 * `limit` rows of a query are returned (one more is read to know there are more).
 */
export async function runSql(pool: pg.Pool, role: string, schema: string, sql: string,
      o: { commit: boolean; limit: number; queryOnly?: boolean }): Promise<SqlResult> {
   const stmt = statementOf(sql);
   const t0 = performance.now();
   const out: SqlResult = { ok: false, fields: null, rows: [], more: false, command: null, rowCount: null, ms: 0, committed: false, readOnly: false, error: null };
   const c = await connectUserCode(pool, role);
   let offset = 0;
   try {
      await c.query('begin');
      await c.query(`set local role ${quoteIdent(role)}`);
      await c.query(`select set_config('search_path', $1, true), set_config('statement_timeout', $2, true)`,
         [`${quoteIdent(schema)}, public`, `${sqlTimeout()}s`]);
      const asQuery = QUERY.test(head(stmt));
      if (o.queryOnly && !asQuery) {
         out.error = { message: 'CSV hanya untuk query (SELECT, WITH, VALUES, TABLE). Jalankan perintah lain dengan tombol Jalankan.' };
         return out;
      }
      let r: pg.QueryResult | null = null;
      if (asQuery) {
         // a query is read through a cursor, so only the rows shown leave the server; a WITH that changes data cannot be
         // a cursor and runs as it is below
         const prefix = 'declare rpx_sql no scroll cursor for ';
         await c.query('savepoint rpx_sql');
         try {
            offset = prefix.length;
            await c.query({ text: prefix + stmt, queryMode: 'extended' } as pg.QueryConfig);
            offset = 0;
            r = await c.query({ text: `fetch forward ${o.limit + 1} from rpx_sql`, rowMode: 'array', types: RAW_TEXT });
            await c.query('close rpx_sql');
            out.command = 'SELECT';
            out.readOnly = true;
         } catch (e) {
            const code = (e as { code?: string }).code;
            if (o.queryOnly || (code !== '0A000' && code !== '42601')) throw e;
            await c.query('rollback to savepoint rpx_sql');
            offset = 0;
            r = null;
         }
      }
      if (!r) {
         r = await c.query({ text: stmt, rowMode: 'array', types: RAW_TEXT, queryMode: 'extended' } as pg.QueryConfig);
         out.command = r.command ?? null;
      }
      if (r.fields.length) {
         out.fields = r.fields.map(f => ({ name: f.name, numeric: NUMERIC_OIDS.has(f.dataTypeID), bytea: f.dataTypeID === BYTEA_OID }));
         const rows = r.rows as (string | null)[][];
         out.more = rows.length > o.limit;
         out.rows = rows.slice(0, o.limit);
      }
      out.rowCount = out.command === 'SELECT' ? out.rows.length : r.rowCount ?? null;
      await c.query(o.commit ? 'commit' : 'rollback');
      out.committed = o.commit && !out.readOnly;   // a query read through a cursor changed nothing
      out.ok = true;
   } catch (e) {
      const pe = e as { message: string; detail?: string; hint?: string; code?: string; position?: string };
      out.error = { message: pe.message, detail: pe.detail, hint: pe.hint, code: pe.code };
      if (pe.position) {
         const pos = Number(pe.position) - offset;
         if (pos >= 1 && pos <= stmt.length + 1) Object.assign(out.error, where(stmt, pos));
      }
      if (pe.code === '57014') out.error.message = `Dihentikan karena lebih dari ${sqlTimeout()} detik (RPX_SQL_TIMEOUT).`;
   } finally {
      await c.query('rollback').catch(() => {});
      c.release();
      out.ms = Math.round(performance.now() - t0);
   }
   return out;
}

export interface Ws { role: string; schemas: string[] }
export async function workspace(pool: pg.Pool, s: DevSession): Promise<Ws> {
   const role = (await pool.query('select db_role from rpx.workspaces where id = $1', [s.workspaceId])).rows[0].db_role as string;
   const schemas = (await pool.query('select schema_name from rpx.workspace_schemas where workspace_id = $1 order by schema_name', [s.workspaceId]))
      .rows.map(r => r.schema_name as string);
   return { role, schemas };
}

interface HistoryRow { id: string; schema_name: string; statement: string; ran_at: string; ok: boolean; command: string | null; row_count: number | null; elapsed_ms: number; committed: boolean }
async function history(pool: pg.Pool, s: DevSession): Promise<HistoryRow[]> {
   return (await pool.query(
      `select h.id::text as id, schema_name, statement, ran_at, ok, command, row_count, elapsed_ms, committed
         from rpx.sql_history h where h.dev_user_id = $1 order by h.id desc limit $2`, [s.userId, HISTORY_SHOWN])).rows;
}

async function record(pool: pg.Pool, s: DevSession, schema: string, sql: string, r: SqlResult): Promise<void> {
   await pool.query(
      `insert into rpx.sql_history (dev_user_id, schema_name, statement, ok, command, row_count, elapsed_ms, committed)
       values ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [s.userId, schema, sql, r.ok, r.command, r.rowCount, r.ms, r.committed]);
   await pool.query(
      `delete from rpx.sql_history where dev_user_id = $1
          and id < (select min(id) from (select id from rpx.sql_history where dev_user_id = $1 order by id desc limit $2) k)`,
      [s.userId, HISTORY_KEEP]);
}

interface Form { schema: string; sql: string; commit: boolean }

export function registerSql(app: FastifyInstance, { pool, send, dev }: BuilderContext): void {
   app.get('/builder/sql', async (req, reply) => {
      const s = await dev(req, reply);
      if (!s) return reply;
      const w = await workspace(pool, s);
      const q = req.query as Record<string, string>;
      const hist = await history(pool, s);
      // "Pakai lagi": a statement from this developer's own history back in the editor
      let again: HistoryRow | undefined;
      if (q.h && /^\d{1,18}$/.test(q.h)) {
         again = (await pool.query('select schema_name, statement from rpx.sql_history where id = $1 and dev_user_id = $2', [q.h, s.userId])).rows[0];
      }
      const schema = [again?.schema_name, q.schema, hist[0]?.schema_name].find(x => x && w.schemas.includes(x)) ?? w.schemas[0] ?? '';
      // a statement handed over by a link (Object Browser "Query di SQL Commands"): only shown, never run
      const given = typeof q.sql === 'string' ? q.sql.slice(0, SQL_MAX_LEN) : '';
      return send(reply, sqlView(s, w, { schema, sql: again?.statement ?? given, commit: false }, null, hist, q.cleared === '1'));
   });

   app.post('/builder/sql', async (req, reply) => {
      const s = await dev(req, reply);
      if (!s) return reply;
      const w = await workspace(pool, s);
      const b = req.body as Record<string, string | undefined>;
      const f: Form = { schema: b.schema ?? '', sql: (b.sql ?? '').replace(/\r\n/g, '\n'), commit: b.commit === '1' };
      const csv = b.action === 'csv';
      const problem = !w.schemas.includes(f.schema) ? 'Pilih skema workspace ini.' : refusal(f.sql);
      if (problem) {
         const r: SqlResult = { ok: false, fields: null, rows: [], more: false, command: null, rowCount: null, ms: 0, committed: false, readOnly: false, error: { message: problem } };
         return send(reply, sqlView(s, w, f, r, await history(pool, s)), 422);
      }
      const r = await runSql(pool, w.role, f.schema, f.sql, csv ? { commit: false, limit: SQL_MAX_CSV, queryOnly: true } : { commit: f.commit, limit: SQL_MAX_ROWS });
      if (!(csv && r.error && !r.error.code)) await record(pool, s, f.schema, f.sql, r);
      if (csv && r.ok && r.fields) {
         const stamp = new Date().toISOString().slice(0, 10);
         reply.header('Content-Disposition', `attachment; filename="sql-${s.workspace}-${stamp}.csv"`);
         if (r.more) reply.header('X-Rpx-Truncated', String(SQL_MAX_CSV));
         return reply.type('text/csv; charset=utf-8')
            .send(toCsv(r.fields.map(x => ({ name: x.name, label: x.name, numeric: x.numeric })), r.rows.map(row => row.map((v, i) => r.fields![i]!.bytea ? byteaText(v) : v))));
      }
      return send(reply, sqlView(s, w, f, r, await history(pool, s)), r.ok ? 200 : 422);
   });

   app.post('/builder/sql/history/clear', async (req, reply) => {
      const s = await dev(req, reply);
      if (!s) return reply;
      await pool.query('delete from rpx.sql_history where dev_user_id = $1', [s.userId]);
      return reply.redirect('/builder/sql?cleared=1', 303);
   });
}

/** a bytea value as its size, not its bytes */
function byteaText(v: string | null): string | null {
   if (v === null) return null;
   const n = v.startsWith('\\x') ? (v.length - 2) / 2 : v.length;
   return `(bytea, ${INT.format(n)} byte)`;
}

const COMMAND_LABEL: Record<string, string> = {
   SELECT: 'baris', INSERT: 'baris ditambah', UPDATE: 'baris diubah', DELETE: 'baris dihapus', MERGE: 'baris digabung', COPY: 'baris disalin',
};
/** "3 baris diubah", "CREATE berhasil" */
function outcome(r: SqlResult): string {
   if (!r.command) return 'Perintah berhasil';
   const label = COMMAND_LABEL[r.command];
   return label && r.rowCount !== null ? `${INT.format(r.rowCount)} ${label}` : `${r.command} berhasil`;
}
const changesData = (r: SqlResult) => !r.readOnly && r.command !== 'SHOW' && r.command !== 'EXPLAIN';

/** the result of a run: what was kept or rolled back, the rows as a table, or the error (also used by the Object Browser) */
export function resultHtml(r: SqlResult, opts: { more?: string } = {}): SafeHtml {
   if (r.error) {
      const e = r.error;
      const at = e.line ? `Baris ${e.line}, kolom ${e.column}. ` : '';
      return alert('danger', e.code ? 'Perintah gagal' : 'Perintah tidak dijalankan', html`<p>${e.message}</p>
         ${e.detail ? html`<p class="r-help">${e.detail}</p>` : ''}${e.hint ? html`<p class="r-help">Petunjuk: ${e.hint}</p>` : ''}
         ${at || e.code ? html`<p class="r-help">${at}${e.code ? html`Kode <span class="r-mono">${e.code}</span>.` : ''}${e.code ? ' Tidak ada yang tersimpan.' : ''}</p>` : ''}`);
   }
   const ms = `${INT.format(r.ms)} ms`;
   const saved = changesData(r)
      ? (r.committed
         ? alert('success', `${outcome(r)} · disimpan (commit)`, html`<p class="r-help">${ms}</p>`)
         : alert('info', `${outcome(r)} · dibatalkan (rollback)`, html`<p class="r-help">${ms}. Perubahan tidak disimpan. Centang <strong>Simpan perubahan (commit)</strong> lalu jalankan lagi untuk menyimpannya.</p>`))
      : html``;
   if (!r.fields) return saved;
   const status = r.more
      ? `${INT.format(r.rows.length)} baris pertama ditampilkan (masih ada lagi) · ${ms}. ${opts.more ?? `Unduh CSV untuk sampai ${INT.format(SQL_MAX_CSV)} baris.`}`
      : `${INT.format(r.rows.length)} baris · ${ms}`;
   const fields = r.fields;
   const cell = (v: string | null, i: number) => {
      const f = fields[i]!;
      const cls = f.numeric ? raw(' class="r-num"') : '';
      if (v === null) return html`<td${cls}><span class="r-muted">(null)</span></td>`;
      if (f.bytea) return html`<td${cls}><span class="r-muted">${byteaText(v)}</span></td>`;
      return html`<td${cls}>${v.length > 400 ? `${v.slice(0, 400)}…` : v}</td>`;
   };
   const table = r.rows.length
      ? html`<div class="r-table-wrap r-sql__rows" tabindex="0" role="group" aria-label="Hasil query"><table class="r-table r-table--compact" id="sql-rows">
          <caption class="r-sr-only">Hasil query</caption>
          <thead><tr>${fields.map(f => html`<th scope="col"${f.numeric ? raw(' class="r-num"') : ''}>${f.name}</th>`)}</tr></thead>
          <tbody>${r.rows.map(row => html`<tr>${row.map(cell)}</tr>`)}</tbody></table></div>`
      : html`<div class="r-empty"><p class="r-empty__title">Tidak ada baris</p><p class="r-help">Query berhasil, tetapi tidak mengembalikan baris.</p></div>`;
   return html`${saved}<p class="r-help r-sql__status" role="status">${status}</p>${table}`;
}

function sqlView(dev: DevSession, w: Ws, f: Form, r: SqlResult | null, hist: HistoryRow[], cleared = false): SafeHtml {
   const region = (id: string, title: string, content: SafeHtml, flush = false, footer?: SafeHtml) => html`<section class="r-region" aria-labelledby="${id}-title">
  <div class="r-region__header"><h2 class="r-region__title" id="${id}-title">${title}</h2></div>
  <div class="r-region__body${flush ? ' r-region__body--flush' : ''}">${content}</div>${footer ? html`<div class="r-region__footer">${footer}</div>` : ''}
</section>`;
   const lines = Math.min(20, Math.max(6, f.sql.split('\n').length + 1));
   const editor = html`<form class="r-region" method="post" action="/builder/sql" aria-labelledby="sql-title" data-sql-form>
  <input type="hidden" name="__csrf" value="${dev.csrf}">
  <div class="r-region__header"><h2 class="r-region__title" id="sql-title">Perintah</h2></div>
  <div class="r-region__body"><div class="r-form">
    <div class="r-field r-col-4"><label class="r-label" for="sql-schema">Skema</label>
      <select class="r-input" id="sql-schema" name="schema">${w.schemas.map(x => html`<option value="${x}"${attrIf('selected', x === f.schema)}>${x}</option>`)}</select></div>
    <div class="r-field r-col-12"><label class="r-label" for="sql-text">Perintah SQL</label>
      <textarea class="r-input r-mono r-prop-code r-sql__text" id="sql-text" name="sql" rows="${lines}" spellcheck="false" autocomplete="off"
        aria-describedby="sql-help" data-ctrl-enter${r === null ? raw(' autofocus') : ''}>${f.sql}</textarea>
      <p class="r-help" id="sql-help">Satu perintah setiap kali: query, DML, DDL, atau blok <span class="r-mono">do $$ … $$</span>. Ctrl+Enter menjalankan.
        Berjalan sebagai <span class="r-mono">${w.role}</span>, paling lama ${sqlTimeout()} detik; query menampilkan ${INT.format(SQL_MAX_ROWS)} baris pertama.</p></div>
    <div class="r-field r-col-12 r-field--check"><label class="r-choice"><input type="checkbox" name="commit" value="1"${attrIf('checked', f.commit)} aria-describedby="sql-commit-help"> Simpan perubahan (commit)</label>
      <p class="r-help" id="sql-commit-help">Tanpa centang, perubahan dari perintah dibatalkan (rollback) sesudah dijalankan; hasilnya tetap ditampilkan.</p></div>
  </div></div>
  <div class="r-region__footer">
    <button type="submit" class="r-btn r-btn--primary" name="action" value="run">${icon('play')} Jalankan</button>
    <button type="submit" class="r-btn" name="action" value="csv">${icon('download')} Unduh CSV</button>
  </div>
</form>`;
   const result = r ? region('sql-result', 'Hasil', resultHtml(r), !!(r.fields && r.rows.length)) : html``;
   const histTable = hist.length
      ? html`<div class="r-table-wrap" tabindex="0" role="group" aria-label="Riwayat perintah"><table class="r-table r-table--compact" id="sql-history">
          <caption class="r-sr-only">Riwayat perintah</caption>
          <thead><tr><th scope="col">Waktu</th><th scope="col">Skema</th><th scope="col">Perintah</th><th scope="col">Hasil</th><th scope="col" class="r-num">Durasi</th><th scope="col"><span class="r-sr-only">Aksi</span></th></tr></thead>
          <tbody>${hist.map(h => {
             const text = h.statement.replace(/\s+/g, ' ').trim();
             const res = !h.ok ? html`<span class="r-badge r-badge--danger">Gagal</span>`
                : html`${h.command ?? ''}${h.row_count !== null && h.command && COMMAND_LABEL[h.command] ? ` · ${INT.format(h.row_count)}` : ''}${h.committed || (h.command && h.command !== 'SELECT') ? html` <span class="r-badge r-badge--${h.committed ? 'success' : 'info'}">${h.committed ? 'commit' : 'rollback'}</span>` : ''}`;
             return html`<tr><td>${time(pgTime(h.ran_at))}</td><td class="r-mono">${h.schema_name}</td>
               <td class="r-mono r-sql__hist">${text.length > 120 ? `${text.slice(0, 120)}…` : text}</td><td>${res}</td><td class="r-num">${INT.format(h.elapsed_ms)} ms</td>
               <td><a class="r-btn r-btn--sm r-btn--ghost" href="/builder/sql?h=${h.id}" aria-label="Pakai lagi: ${text.slice(0, 60)}">${icon('history')} Pakai lagi</a></td></tr>`;
          })}</tbody></table></div>`
      : html`<div class="r-empty"><p class="r-empty__title">Belum ada riwayat</p><p class="r-help">Perintah yang Anda jalankan tercatat di sini, hanya untuk Anda.</p></div>`;
   const clear = hist.length ? html`<form method="post" action="/builder/sql/history/clear">
      <input type="hidden" name="__csrf" value="${dev.csrf}">
      <button type="submit" class="r-btn r-btn--ghost r-btn--sm" data-confirm="Hapus semua riwayat perintah Anda?">Hapus riwayat</button></form>` : undefined;
   const flash = cleared ? { kind: 'success' as const, text: 'Riwayat perintah dihapus.' } : null;
   const body = w.schemas.length
      ? html`${editor}${result}${region('sql-hist', 'Riwayat', histTable, hist.length > 0, clear)}
<p class="r-help">Hanya untuk developer workspace ini. Perintah dan hasilnya (bukan isi barisnya) tercatat di riwayat Anda; ${HISTORY_KEEP} yang terakhir disimpan.</p>`
      : alert('warning', 'Workspace ini belum punya skema', html`<p class="r-help">Tambahkan skema dengan <span class="r-mono">npm run rpx -- ws create</span>.</p>`);
   return shell({ dev, section: 'sql', title: 'SQL Commands', flash, body });
}
