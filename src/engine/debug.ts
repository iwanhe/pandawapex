import { performance } from 'node:perf_hooks';
import type pg from 'pg';

// Debug messages (padanan APEX debug): while a session has debug on (developer toolbar → Debug), each request it makes
// is recorded as one view with its messages: which steps ran, how long each took, the SQL that was run. Messages
// name items and components, never their values, so passwords and personal data stay out of the log.

const MAX_MESSAGES = 1000;
/** views kept per application; older ones go when a new one is written */
const KEEP_VIEWS = 500;

export interface DebugMessage { ms: number; component: string; message: string }

/** statements of the engine itself, not worth a line each */
const QUIET = /^\s*(begin|commit|rollback|savepoint|release savepoint|set |reset |select set_config\(|select rpx_rt\.(ctx_init|ctx_items|v\b)|drop function pg_temp\.)/i;

export class DebugLog {
   readonly started = performance.now();
   readonly messages: DebugMessage[] = [];
   private dropped = 0;

   log(component: string, message: string): void {
      if (this.messages.length >= MAX_MESSAGES) { this.dropped++; return; }
      this.messages.push({ ms: performance.now() - this.started, component, message: message.length > 4000 ? `${message.slice(0, 4000)} …` : message });
   }

   /** run fn, then log how long it took */
   async time<T>(component: string, message: string, fn: () => Promise<T>): Promise<T> {
      const t = performance.now();
      try {
         return await fn();
      } finally {
         this.log(component, `${message} (${(performance.now() - t).toFixed(1)} ms)`);
      }
   }

   get elapsed(): number { return performance.now() - this.started; }

   /**
    * Log every statement run on this connection until the returned function is called (before the connection goes back
    * to the pool). Statement text and the number of parameters only: parameter values can be personal data.
    */
   trace(c: pg.PoolClient): () => void {
      const original = c.query;
      const log = this;
      (c as { query: unknown }).query = function (this: pg.PoolClient, ...args: unknown[]) {
         const first = args[0] as string | { text: string; values?: unknown[] };
         const text = typeof first === 'string' ? first : first?.text;
         const values = typeof first === 'string' ? args[1] : first?.values;
         const result = (original as (...a: unknown[]) => unknown).apply(this, args);
         if (typeof text !== 'string' || QUIET.test(text) || !(result instanceof Promise)) return result;
         const t = performance.now();
         const n = Array.isArray(values) ? values.length : 0;
         const done = (ok: boolean) => log.log('sql', `${text.trim()}${n ? `\n(${n} parameter)` : ''}\n${ok ? '' : 'GAGAL, '}${(performance.now() - t).toFixed(1)} ms`);
         return result.then(r => { done(true); return r; }, e => { done(false); throw e; });
      };
      return () => { c.query = original; };
   }

   /** write the view and its messages; never fails the request it describes */
   async save(pool: pg.Pool, v: { sessionId: string; appId: string; pageNo: number; kind: string; request: string | null; username: string; status: number }): Promise<void> {
      if (this.dropped) this.log('debug', `${this.dropped} pesan lain tidak dicatat (batas ${MAX_MESSAGES} per permintaan)`);
      const c = await pool.connect();
      try {
         await c.query('begin');
         const r = await c.query(
            `insert into rpx.debug_views (session_id, app_id, page_no, kind, request, username, elapsed_ms, status)
             values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
            [v.sessionId, v.appId, v.pageNo, v.kind, v.request, v.username, this.elapsed.toFixed(1), v.status]);
         if (this.messages.length) {
            await c.query(
               `insert into rpx.debug_messages (session_id, page_view_id, elapsed_ms, component, message)
                select $1, $2, ms, comp, msg from unnest($3::numeric[], $4::text[], $5::text[]) as t(ms, comp, msg)`,
               [v.sessionId, r.rows[0].id, this.messages.map(m => m.ms.toFixed(3)), this.messages.map(m => m.component), this.messages.map(m => m.message)]);
         }
         await c.query(
            `delete from rpx.debug_views where app_id = $1 and id not in
               (select id from rpx.debug_views where app_id = $1 order by started_at desc limit ${KEEP_VIEWS})`, [v.appId]);
         await c.query('commit');
      } catch (e) {
         await c.query('rollback').catch(() => {});
         console.error('debug log not saved:', (e as Error).message);
      } finally {
         c.release();
      }
   }
}
