import { createHash, createHmac, pbkdf2Sync, randomBytes } from 'node:crypto';
import pg from 'pg';
import { parse as parseConnection } from 'pg-connection-string';

// Keep dates, timestamps and numerics as the text PostgreSQL sends: the engine works with
// session state as text (like APEX), and JS Date / float conversions would lose precision or shift time zones.
for (const oid of [1082, 1083, 1114, 1184, 1266, 1700, 20]) {
   pg.types.setTypeParser(oid, (v: string) => v);
}

export type Pool = pg.Pool;
export type Client = pg.PoolClient;

export function createPool(connectionString: string): pg.Pool {
   const pool = new pg.Pool({ connectionString, max: Number(process.env.RPX_POOL_MAX ?? 10) });
   // An idle client can lose its connection (database restart, admin termination). Without a listener node-postgres
   // re-emits that as an uncaught 'error' and the whole server stops; the pool already drops the broken client.
   pool.on('error', err => console.error(`[db] idle connection closed: ${err.message}`));
   return pool;
}

// ---------------------------------------------------------------------------------------------------------------------
// Developer code runs on a connection that logs in AS the workspace role (BUG-015).
//
// SET ROLE alone is not a boundary: code running under it can RESET ROLE (or set_config('role', 'none', ...)) and
// continue as the login role of the connection. So the engine keeps one small pool per workspace role, logged in as
// that role: whatever developer code does to the role, it stays the workspace role.
// The role's password is random, kept in rpx.workspaces.db_password (out of reach of developer code, which cannot read
// rpx.*) and set by `rpx ws create` / migration 0015. An engine allowed to alter roles (superuser, as on a laptop)
// sets one itself when it is missing or no longer matches. RPX_WS_LOGIN=off goes back to SET ROLE on the engine's own
// connection (unsafe: for an emergency only).
// ---------------------------------------------------------------------------------------------------------------------
interface UserLogins { legacy: boolean; pools: Map<string, pg.Pool>; pending: Map<string, Promise<pg.Pool>> }
const userLogins = new WeakMap<pg.Pool, UserLogins>();
const WS_ROLE = /^ws_[a-z0-9_]{1,59}$/;

/** Called once by the server: developer code of every app reached through `pool` logs in as its workspace role. */
export function registerUserLogins(pool: pg.Pool, env: NodeJS.ProcessEnv = process.env): { legacy: boolean } {
   const legacy = (env.RPX_WS_LOGIN ?? '').toLowerCase() === 'off';
   if (!userLogins.has(pool)) userLogins.set(pool, { legacy, pools: new Map(), pending: new Map() });
   return { legacy };
}

export async function closeUserLogins(pool: pg.Pool): Promise<void> {
   const reg = userLogins.get(pool);
   if (!reg) return;
   const pools = [...reg.pools.values()];
   reg.pools.clear();
   reg.pending.clear();
   await Promise.all(pools.map(p => p.end().catch(() => {})));
}

/** A SCRAM-SHA-256 verifier for ALTER ROLE ... PASSWORD (the plain password never reaches the server or its logs). */
export function scramVerifier(password: string, salt: Buffer = randomBytes(16), iterations = 4096): string {
   const salted = pbkdf2Sync(password, salt, iterations, 32, 'sha256');
   const clientKey = createHmac('sha256', salted).update('Client Key').digest();
   const storedKey = createHash('sha256').update(clientKey).digest();
   const serverKey = createHmac('sha256', salted).update('Server Key').digest();
   return `SCRAM-SHA-256$${iterations}:${salt.toString('base64')}$${storedKey.toString('base64')}:${serverKey.toString('base64')}`;
}

/**
 * Give a workspace role LOGIN with a new random password and keep the password in rpx.workspaces. Needs the right to
 * alter the role (superuser, or CREATEROLE with ADMIN OPTION on it). Works on a client inside a transaction too.
 */
export async function setWorkspaceLogin(db: pg.Pool | pg.PoolClient, role: string): Promise<string> {
   if (!WS_ROLE.test(role)) throw new Error(`Not a workspace role: ${role}`);
   const password = randomBytes(24).toString('hex');
   await db.query(`alter role ${quoteIdent(role)} with login password '${scramVerifier(password).replace(/'/g, "''")}'`);
   await db.query('update rpx.workspaces set db_password = $2 where db_role = $1', [role, password]);
   return password;
}

/** Connection settings of the engine's pool with another user: a Unix socket (peer authentication) becomes TCP. */
function loginConfig(pool: pg.Pool, role: string, password: string, env: NodeJS.ProcessEnv): pg.PoolConfig {
   const o = (pool as unknown as { options: pg.PoolConfig }).options;
   const base: pg.PoolConfig = o.connectionString ? { ...parseConnection(o.connectionString) } as pg.PoolConfig : { ...o };
   delete base.connectionString;
   const host = env.RPX_WS_HOST || (typeof base.host === 'string' && base.host.startsWith('/') ? '127.0.0.1' : base.host);
   return { ...base, host, user: role, password, max: Number(env.RPX_WS_POOL_MAX ?? 5), idleTimeoutMillis: 30_000 };
}

const AUTH_FAILED = new Set(['28P01', '28000']);

async function openRolePool(pool: pg.Pool, role: string, env: NodeJS.ProcessEnv): Promise<pg.Pool> {
   const stored = (await pool.query('select db_password from rpx.workspaces where db_role = $1', [role])).rows[0];
   if (!stored) throw new Error(`Role ${role} bukan role workspace yang terdaftar.`);
   const tryOpen = async (password: string) => {
      const p = new pg.Pool(loginConfig(pool, role, password, env));
      p.on('error', err => console.error(`[db] idle connection of ${role} closed: ${err.message}`));
      try {
         (await p.connect()).release();
         return p;
      } catch (e) {
         await p.end().catch(() => {});
         throw e;
      }
   };
   const renew = async () => {
      try {
         return await setWorkspaceLogin(pool, role);
      } catch (e) {
         throw new Error(`Role ${role} belum bisa login dan server tidak berhak menyiapkannya (${(e as Error).message}). `
            + 'Jalankan "npm run rpx -- db migrate" sebagai superuser, lalu mulai ulang server.');
      }
   };
   if (!stored.db_password) return tryOpen(await renew());
   try {
      return await tryOpen(stored.db_password);
   } catch (e) {
      // the role's password changed elsewhere (restore, another database on this server): set a new one if allowed
      if (!AUTH_FAILED.has((e as { code?: string }).code ?? '')) throw e;
      return tryOpen(await renew());
   }
}

/**
 * A connection for developer code of a workspace role. The caller still runs enterUserCode (search path, timeout,
 * context) inside its transaction, and releases the client as usual.
 */
export async function connectUserCode(pool: pg.Pool, role: string, env: NodeJS.ProcessEnv = process.env): Promise<pg.PoolClient> {
   const reg = userLogins.get(pool);
   if (!reg) throw new Error('Developer code needs registerUserLogins(pool) first.');
   if (reg.legacy) return pool.connect();
   if (!WS_ROLE.test(role)) throw new Error(`Not a workspace role: ${role}`);
   const open = async (): Promise<pg.Pool> => {
      let pending = reg.pending.get(role);
      if (!pending) {
         pending = openRolePool(pool, role, env);
         reg.pending.set(role, pending);
      }
      try {
         const p = await pending;
         reg.pools.set(role, p);
         return p;
      } finally {
         reg.pending.delete(role);
      }
   };
   const p = reg.pools.get(role) ?? await open();
   try {
      return await p.connect();
   } catch (e) {
      // the password changed since this pool was opened: open a new one (it reads or renews the password)
      if (!AUTH_FAILED.has((e as { code?: string }).code ?? '') || reg.pools.get(role) !== p) throw e;
      reg.pools.delete(role);
      p.end().catch(() => {});
      return (await open()).connect();
   }
}

const IDENT = /^[a-z_][a-z0-9_$]*$/;

/** Quote an identifier the way format('%I') does. */
export function quoteIdent(name: string): string {
   return IDENT.test(name) ? name : '"' + name.replace(/"/g, '""') + '"';
}

/** Validate and quote "table" or "schema.table" coming from a spec. */
export function quoteQualified(name: string): string {
   const parts = name.split('.');
   if (parts.length > 2 || parts.some(p => !/^[A-Za-z_][A-Za-z0-9_$]*$/.test(p))) {
      throw new Error(`Invalid object name: ${name}`);
   }
   return parts.map(p => quoteIdent(p.toLowerCase())).join('.');
}

export async function withTx<T>(pool: pg.Pool, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
   const c = await pool.connect();
   try {
      await c.query('begin');
      const r = await fn(c);
      await c.query('commit');
      return r;
   } catch (e) {
      await c.query('rollback').catch(() => {});
      throw e;
   } finally {
      c.release();
   }
}

export interface UserCodeContext {
   dbRole: string;            // ws_<workspace>
   parsingSchema: string;
   items: Record<string, string | null>;
   appUser: string;
   appAlias: string;
   sessionId: string;
   timezone?: string;
   statementTimeoutMs?: number;
}

/**
 * Prepare the current transaction to run developer code: switch to the workspace role,
 * the parsing schema, a statement timeout and the rpx_rt context (items, user, app, session).
 * Everything is SET LOCAL, so it ends with the transaction (safe with pooling / PgBouncer).
 */
export async function enterUserCode(c: pg.PoolClient, ctx: UserCodeContext): Promise<void> {
   await c.query(`set local role ${quoteIdent(ctx.dbRole)}`);
   await c.query(`select set_config('search_path', $1, true)
                       , set_config('statement_timeout', $2, true)
                       , set_config('timezone', $3, true)`,
      [`${quoteIdent(ctx.parsingSchema)}, public`, String(ctx.statementTimeoutMs ?? 30000), ctx.timezone ?? 'Asia/Jakarta']);
   await c.query('select rpx_rt.ctx_init($1, $2, $3, $4)',
      [JSON.stringify(ctx.items), ctx.appUser, ctx.appAlias, ctx.sessionId]);
}

/** Read the item map back after developer code ran (set_item writes). */
export async function readUserCodeItems(c: pg.PoolClient): Promise<Record<string, string | null>> {
   const r = await c.query('select rpx_rt.ctx_items() as items');
   return r.rows[0].items ?? {};
}

/** Leave developer-code mode inside the same transaction (back to the engine role). */
export async function leaveUserCode(c: pg.PoolClient): Promise<void> {
   await c.query('reset role');
   await c.query("select set_config('search_path', 'rpx, public', true)");
}

/** Values coming back from developer queries, as session-state text. */
export function toText(v: unknown): string | null {
   if (v === null || v === undefined) return null;
   if (typeof v === 'string') return v;
   if (typeof v === 'boolean') return v ? 'Y' : 'N';
   if (typeof v === 'number' || typeof v === 'bigint') return String(v);
   if (v instanceof Date) return v.toISOString();
   if (Buffer.isBuffer(v)) return null;          // blobs are not session state
   return JSON.stringify(v);
}
