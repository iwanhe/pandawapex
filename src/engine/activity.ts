import { createHash } from 'node:crypto';
import type pg from 'pg';

// Activity log (padanan APEX Monitor Activity): every request of an application user is recorded with its page, kind,
// user, status and duration, so developers can see what is used, by whom, how fast, and what fails. Item values and
// parameters are never recorded; the session is a short hash. Rows older than RPX_ACTIVITY_DAYS are purged.

export interface Activity {
   appId: string; pageNo: number; kind: 'show' | 'accept' | 'da' | 'grid' | 'download';
   request: string | null; username: string | null; sessionId: string | null;
   status: number; elapsedMs: number; error: string | null;
}

export const ACTIVITY_DEFAULT_DAYS = 30;
/** how many days of activity are kept (RPX_ACTIVITY_DAYS; 0 keeps none) */
export function activityDays(env = process.env.RPX_ACTIVITY_DAYS): number {
   if (env === undefined || env.trim() === '') return ACTIVITY_DEFAULT_DAYS;
   const n = Number(env);
   return Number.isInteger(n) && n >= 0 ? n : ACTIVITY_DEFAULT_DAYS;
}

export const sessionHash = (id: string) => createHash('sha256').update(id).digest('hex').slice(0, 16);

/** Record one request. A failure here never fails the request itself: it is only reported to `onError`. */
export async function recordActivity(pool: pg.Pool, a: Activity, onError?: (e: unknown) => void): Promise<void> {
   try {
      await pool.query(
         `insert into rpx.activity_log (app_id, page_no, kind, request, username, session_hash, status, elapsed_ms, error)
          values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
         [a.appId, a.pageNo, a.kind, a.request?.slice(0, 200) ?? null, a.username, a.sessionId ? sessionHash(a.sessionId) : null,
          a.status, Math.round(a.elapsedMs * 10) / 10, a.error?.slice(0, 1000) ?? null]);
   } catch (e) {
      onError?.(e);
   }
}
