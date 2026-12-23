import { randomBytes } from 'node:crypto';
import type pg from 'pg';
import { inSavepoint, pgMessage, runFunctionBody, type Ctx } from './usercode.ts';
import { T } from './ui-text.ts';

// Error handling per application (padanan APEX Error Handling Function), spec `error_handling:`.
//
// A database error raised by developer code (a process, the form's DML, a grid row, dynamic action server code) is
// turned into the message the user reads:
//   1. `constraints`: a message per constraint name (unique, check, foreign key, not null with a named constraint);
//   2. `function`: PL/pgSQL function body that reads rpx_rt.error() and returns a message, or null;
//   3. otherwise the database message, or, with `hide_database_messages`, a reference code (the database message goes
//      to the server log and the debug log under that code). A message the developer raised (P0001) is always shown.
// The function runs as the workspace role in a savepoint that is always rolled back: it can read data, not change it.

export interface ErrorPlace { page: number; component: string; request?: string }
export interface UserMessage {
   text: string;
   /** how the text was chosen */
   by: 'constraint' | 'function' | 'hidden' | 'database' | 'other';
}

interface PgError { code?: string; message?: string; detail?: string; hint?: string; constraint?: string; table?: string; column?: string; schema?: string }

/** a PostgreSQL error (SQLSTATE of five characters), not a bug of the engine */
export function isDbError(e: unknown): e is PgError {
   const code = (e as PgError | null)?.code;
   return typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code);
}

/**
 * The message for an error of developer code. `c` must be inside a transaction that can still run statements (after a
 * rollback to a savepoint, or a fresh one) with enterUserCode done.
 */
export async function userMessage(c: pg.PoolClient, ctx: Ctx, e: unknown, at: ErrorPlace): Promise<UserMessage> {
   const raw = pgMessage(e);
   if (!isDbError(e)) return { text: raw, by: 'other' };
   const eh = ctx.app.errorHandling;
   const dbg = ctx.debug;
   if (e.constraint && eh.constraints[e.constraint]) {
      dbg?.log('error handling', `${at.component}: constraint ${e.constraint} → pesan dari spec (asli: ${raw})`);
      return { text: eh.constraints[e.constraint], by: 'constraint' };
   }
   if (eh.fn) {
      const info = {
         code: e.code, message: e.message ?? null, detail: e.detail ?? null, hint: e.hint ?? null, constraint: e.constraint ?? null,
         table: e.table ?? null, column: e.column ?? null, schema: e.schema ?? null,
         component: at.component, page: at.page, request: at.request ?? null,
      };
      const r = await inSavepoint(c, async () => {
         await c.query(`select set_config('rpx.error', $1, true), set_config('statement_timeout', '3000', true)`, [JSON.stringify(info)]);
         const out = await runFunctionBody(c, ctx, eh.fn!, 'text');
         // nothing the function did is kept, its settings included (rolled back with the savepoint)
         throw new Rollback(typeof out === 'string' ? out : null);
      });
      const out = !r.ok && r.error instanceof Rollback ? r.error.text : null;
      if (!r.ok && !(r.error instanceof Rollback)) {
         console.warn(`[rpx] error handling function of ${ctx.app.alias} failed: ${pgMessage(r.error)}`);
         dbg?.log('error handling', `fungsi error handling gagal, pesan bawaan dipakai: ${pgMessage(r.error)}`);
      }
      if (out && out.trim()) {
         dbg?.log('error handling', `${at.component}: pesan dari fungsi error handling (asli: ${raw})`);
         return { text: out.trim(), by: 'function' };
      }
   }
   // `raise exception '...'` (P0001) is a message the developer wrote for the user: never hidden
   if (eh.hideDatabaseMessages && e.code !== 'P0001') {
      const ref = randomBytes(4).toString('hex').toUpperCase();
      console.error(`[rpx] ${ref} ${ctx.app.alias} halaman ${at.page} ${at.component}: ${raw}`);
      dbg?.log('error handling', `${at.component}: kode referensi ${ref}: ${raw}`);
      return { text: T('Data tidak dapat diproses. Sampaikan kode referensi %0 kepada pengelola aplikasi.', ref), by: 'hidden' };
   }
   return { text: raw, by: 'database' };
}

class Rollback extends Error {
   readonly text: string | null;
   constructor(text: string | null) { super('rollback'); this.text = text; }
}
