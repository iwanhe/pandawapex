import type pg from 'pg';
import { exportSpec } from '../spec/export.ts';
import { SpecError, type AppSpec } from '../spec/import.ts';
import type { DevSession } from './session.ts';
import { when } from './views.ts';

// Page locks (padanan APEX Page Locks). A developer locks a page while working on it; until it is released, builder
// saves that change that page are refused for everyone else. The check sits in the builder's one import path
// (importText), so Page Designer, the layout view, page deletion and a whole-spec import in the builder all respect it.
// `rpx app import` on the command line is a deployment step and does not look at locks.

export interface PageLock { pageNo: number; devUserId: string; username: string; comment: string | null; lockedAt: Date }

type Q = pg.Pool | pg.PoolClient;

export async function locksOf(c: Q, appId: string): Promise<Map<number, PageLock>> {
   const r = await c.query(
      `select l.page_no, l.dev_user_id, d.username, l.comment, l.locked_at
         from rpx.page_locks l join rpx.dev_users d on d.id = l.dev_user_id
        where l.app_id = $1 order by l.page_no`, [appId]);
   return new Map(r.rows.map(x => [x.page_no as number,
      { pageNo: x.page_no, devUserId: x.dev_user_id, username: String(x.username), comment: x.comment, lockedAt: parseTime(x.locked_at) }]));
}

export async function lockOf(c: Q, appId: string, pageNo: number): Promise<PageLock | null> {
   return (await locksOf(c, appId)).get(pageNo) ?? null;
}

/** Lock a page for this developer. Returns the lock that holds it afterwards (someone else's, when they were first). */
export async function lockPage(c: Q, appId: string, pageNo: number, s: DevSession, comment: string | null): Promise<PageLock> {
   await c.query(
      `insert into rpx.page_locks (app_id, page_no, dev_user_id, comment) values ($1, $2, $3, $4)
       on conflict (app_id, page_no) do update set comment = excluded.comment
        where rpx.page_locks.dev_user_id = excluded.dev_user_id`, [appId, pageNo, s.userId, comment]);
   return (await lockOf(c, appId, pageNo))!;
}

/** Release a lock: its holder, or a workspace administrator for anyone's. False when not allowed (or not locked). */
export async function unlockPage(c: Q, appId: string, pageNo: number, s: DevSession): Promise<boolean> {
   const r = await c.query(
      'delete from rpx.page_locks where app_id = $1 and page_no = $2 and (dev_user_id = $3 or $4)', [appId, pageNo, s.userId, s.isAdmin]);
   return (r.rowCount ?? 0) > 0;
}

export const lockHeldByOther = (l: PageLock | null | undefined, s: DevSession) => !!l && l.devUserId !== s.userId;

const pageKey = (spec: AppSpec | null) =>
   new Map((spec?.pages ?? []).map(p => [p.page, JSON.stringify(p)]));

export interface LockGuard {
   /** after the import, inside the same transaction: refuses the import when it changed someone else's locked page */
   check(): Promise<void>;
}

/**
 * Before an import in the builder: remember the pages that other developers have locked, as they are now. After the
 * import (same transaction) the application is exported again and those pages compared, so the comparison is between
 * two exports (formatting and defaults in the submitted file do not count as a change). Locks of pages that no longer
 * exist are dropped.
 */
export async function guardLocks(c: pg.PoolClient, s: DevSession, alias: string): Promise<LockGuard> {
   const app = await c.query('select id from rpx.applications where workspace_id = $1 and alias = $2', [s.workspaceId, alias]);
   if (!app.rowCount) return { check: async () => {} };
   const appId = String(app.rows[0].id);
   const others = [...(await locksOf(c, appId)).values()].filter(l => l.devUserId !== s.userId);
   const before = others.length ? pageKey(await exportSpec(c, s.workspace, alias)) : new Map<number, string>();
   return {
      async check() {
         const after = await exportSpec(c, s.workspace, alias);
         const now = pageKey(after);
         const problems = others.filter(l => before.get(l.pageNo) !== now.get(l.pageNo)).map(l =>
            `Halaman ${l.pageNo} dikunci oleh ${l.username} sejak ${when(l.lockedAt)}${l.comment ? ` (${l.comment})` : ''}: perubahan pada halaman itu tidak disimpan. Minta ${l.username} membuka kuncinya${s.isAdmin ? ', atau buka kuncinya di Page Designer halaman itu' : ''}.`);
         if (problems.length) throw new SpecError(problems);
         await c.query('delete from rpx.page_locks where app_id = $1 and not (page_no = any($2::int[]))', [appId, after.pages.map(p => p.page)]);
      },
   };
}

/** timestamptz arrives as PostgreSQL text (see engine/db.ts) */
const parseTime = (v: string) => new Date(String(v).replace(' ', 'T').replace(/([+-]\d\d)$/, '$1:00'));
