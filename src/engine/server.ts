import { readFileSync, existsSync } from 'node:fs';
import { join, normalize } from 'node:path';
import { randomUUID } from 'node:crypto';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import formbody from '@fastify/formbody';
import multipart from '@fastify/multipart';
import cookie from '@fastify/cookie';
import { hash, verify as verifyPassword } from '@node-rs/argon2';
import type pg from 'pg';
import { safeEqual } from './checksum.ts';
import { loadApp, type AppDef, type PageDef } from './model.ts';
import { LANG_COOKIE, localize, pickLang } from './i18n.ts';
import { runWithUi, setUiLang, setUiScript, setUiTheme, T } from './ui-text.ts';
import { themeCss, themed, themeVersion } from './theme.ts';
import { acceptPage, appBase, langLinks, callDynamicAction, applyUrlArgs, HttpError, renderPage, storedFile, type Ctx, type RenderState } from './runtime.ts';
import type { Upload } from './usercode.ts';
import { cookieName, cookiePath, createSession, deleteSession, loadSession, saveState, type Session } from './session.ts';
import { Evaluator } from './guard.ts';
import { downloadRows, initial, irState, okMessageKey, stateKey } from './ir.ts';
import { listReports, reportAction, reportRights } from './saved-report.ts';
import { gridDownloadRows, saveGrid } from './grid.ts';
import { collectionImage } from './collection.ts';
import { itemEndpoint } from './items.ts';
import { toCsv, toXlsx } from './export.ts';
import { closeUserLogins, connectUserCode, enterUserCode, registerUserLogins } from './db.ts';
import { bindValues } from './session.ts';
import { activityDays, recordActivity, type Activity } from './activity.ts';
import { finishLogin, identityFrom, OidcSetupError, oidcConfiguration, startLogin } from './oidc.ts';
import rateLimit from '@fastify/rate-limit';
import { dialogClosed, dialogTopRedirect, errorPage, loginPage, sessionStatePage } from './templates.ts';
import { registerBuilder } from '../builder/routes.ts';
import { DEV_RT_COOKIE, loadDevSession } from '../builder/session.ts';
import { DebugLog } from './debug.ts';

export interface ServerOptions {
   pool: pg.Pool;
   secret: string;
   secureCookies?: boolean;
   /** true: log to stdout. An object: Fastify logger options (tests pass `{ stream }`). Query-string values are never logged. */
   logger?: boolean | { stream?: { write: (line: string) => void }; level?: string };
   /** external base URL (e.g. https://apps.kcsi.co.id) used for the OIDC redirect URI; defaults to the request host */
   publicUrl?: string;
   /** tests only: allow an http:// issuer */
   allowInsecureOidc?: boolean;
   /** login / SSO attempts per IP per minute */
   loginRateLimit?: number;
   /**
    * Which proxies to believe for the client IP (rate limits, logs): Fastify's `trustProxy`.
    * Default true (any). Behind one local proxy such as cloudflared use 1; exposed directly use false.
    */
   trustProxy?: boolean | number | string;
   /**
    * Host names that may serve the builder (/builder). Unset: every host. Empty list: nowhere (builder off).
    * Compared with the Host header, so a public demo host can refuse the builder even when the edge is misconfigured.
    */
   builderHosts?: string[];
}

/** `/r/x/emp/2?P2_ID=7839&cs=ab12` -> `/r/x/emp/2?P2_ID=*&cs=*` */
export function redactUrl(url: string): string {
   const i = url.indexOf('?');
   if (i < 0) return url;
   const names = url.slice(i + 1).split('&').filter(Boolean).map(p => `${p.split('=', 1)[0]}=*`);
   return names.length ? `${url.slice(0, i)}?${names.join('&')}` : url.slice(0, i);
}

/** RPX_TRUST_PROXY: "true" | "false" | hop count | comma-separated addresses/CIDRs. Unset keeps the default (true). */
export function parseTrustProxy(v: string | undefined): boolean | number | string | undefined {
   const s = (v ?? '').trim().toLowerCase();
   if (!s) return undefined;
   if (s === 'true') return true;
   if (s === 'false' || s === '0') return false;
   if (/^\d+$/.test(s)) return Number(s);
   return s;
}

/** RPX_BUILDER_HOSTS: comma-separated host names, or "none". Unset: builder on every host. */
export function parseBuilderHosts(v: string | undefined): string[] | undefined {
   const s = (v ?? '').trim().toLowerCase();
   if (!s) return undefined;
   if (s === 'none') return [];
   return s.split(',').map(h => h.trim().replace(/:\d+$/, '')).filter(Boolean);
}

const STATIC_DIR = join(import.meta.dirname, '../client');
const STATIC_TYPES: Record<string, string> = {
   '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml',
};
const MAX_FAILED_LOGINS = 5;
// verifying unknown users against a real hash keeps "unknown user" as slow as "wrong password"
let dummyHash: Promise<string> | null = null;
const getDummyHash = () => (dummyHash ??= hash(randomUUID()));

/** the developer signed in to the builder for this app's workspace, in this browser (developer toolbar), or undefined */
async function devFor(pool: pg.Pool, req: FastifyRequest, appDef: AppDef): Promise<{ username: string } | undefined> {
   const id = req.cookies[DEV_RT_COOKIE];
   if (!id) return undefined;
   const s = await loadDevSession(pool, id);
   return s && s.workspaceId === appDef.workspaceId ? { username: s.username } : undefined;
}

const debugFor = (s: Session): DebugLog | undefined => s.debugLevel > 0 ? new DebugLog() : undefined;

/** an unexpected error gets its reference code where it happens, so the activity log and the error page share it */
export const refOf = (e: unknown): string => {
   const x = e as { rpxRef?: string };
   return (x.rpxRef ??= randomUUID().slice(0, 8));
};
/** what went wrong, for the activity log: the message users saw, or the reference code of an unexpected error */
export const errorText = (e: unknown): string => e instanceof HttpError ? `${e.title}: ${e.message}` : `Kesalahan tak terduga (kode ${refOf(e)}): ${String((e as Error)?.message ?? e)}`;

/** the message of a JSON answer (dynamic action, grid save) that failed */
const jsonProblem = (x: { body: unknown }): string | null => {
   const b = x.body as { error?: unknown; problems?: unknown[] } | null;
   if (b && typeof b.error === 'string') return b.error;
   if (b && Array.isArray(b.problems)) return `${b.problems.length} isian ditolak`;
   return null;
};

/**
 * Run one request of an application page: it goes to the activity log (every user), and to the debug log when the
 * session has Debug on (see debug.ts). Both are recorded also when the request fails.
 */
async function tracked<T>(ctx: Ctx, page: PageDef, kind: Activity['kind'], request: string | null, fn: () => Promise<T>,
   status: (r: T) => number, problem: (r: T) => string | null = () => null): Promise<T> {
   const t0 = performance.now();
   let code = 500;
   let error: string | null = null;
   try {
      const r = await fn();
      code = status(r);
      if (code >= 400) error = problem(r);
      return r;
   } catch (e) {
      code = e instanceof HttpError ? e.status : 500;
      error = errorText(e);
      ctx.debug?.log('error', e instanceof HttpError ? `${e.title}: ${e.message}` : String((e as Error).message ?? e));
      throw e;
   } finally {
      if (ctx.debug) await ctx.debug.save(ctx.pool, { sessionId: ctx.session.id, appId: ctx.app.id, pageNo: page.no, kind, request, username: ctx.session.username, status: code });
      if (activityDays() > 0) {
         await recordActivity(ctx.pool, {
            appId: ctx.app.id, pageNo: page.no, kind, request, username: ctx.session.username ?? null, sessionId: ctx.session.id,
            status: code, elapsedMs: performance.now() - t0, error,
         });
      }
   }
}

/**
 * A page form posted as multipart (it has a file item): the fields as formbody would give them, the files by item name.
 * A file is read up to one byte past the largest limit of the page's file items, so an oversized file is noticed
 * (truncated) without holding more of it in memory.
 */
async function readMultipart(req: FastifyRequest, page: PageDef): Promise<{ body: Record<string, string | string[]>; uploads: Map<string, Upload> }> {
   const maxKb = Math.max(1, ...page.items.filter(i => i.type === 'file').map(i => i.file!.maxKb));
   const body: Record<string, string | string[]> = {};
   const uploads = new Map<string, Upload>();
   for await (const part of req.parts({ limits: { fileSize: maxKb * 1024 + 1, files: 20, fields: 1000 }, throwFileSizeLimit: false } as never)) {
      if (part.type === 'file') {
         const data = await part.toBuffer();
         // an empty file box is posted as a part with no name: nothing chosen
         if (part.filename) uploads.set(part.fieldname, { filename: part.filename.split(/[\\/]/).pop()!.slice(0, 255), mimetype: part.mimetype, data, truncated: part.file.truncated });
      } else {
         const v = String(part.value);
         const had = body[part.fieldname];
         body[part.fieldname] = had === undefined ? v : [...[had].flat(), v];
      }
   }
   return { body, uploads };
}

export function buildServer(opts: ServerOptions): FastifyInstance {
   if (!opts.secret || opts.secret.length < 32) throw new Error('RPX_SECRET must be at least 32 characters');
   // a hop count is supported at runtime (Fastify docs) but missing from its types
   const trustProxy = (opts.trustProxy ?? true) as boolean;
   // the access log keeps the path and the names of URL arguments, never their values (item values, search text, OIDC codes)
   const logger = opts.logger
      ? { ...(typeof opts.logger === 'object' ? opts.logger : {}),
          serializers: { req: (req: FastifyRequest) => ({ method: req.method, url: redactUrl(req.url), host: req.headers.host, remoteAddress: req.ip }) } }
      : false;
   const app = Fastify({ logger, trustProxy, bodyLimit: 1024 * 1024 });
   // developer code logs in as its workspace role (BUG-015); RPX_WS_LOGIN=off is the unsafe way back
   if (registerUserLogins(opts.pool).legacy) {
      console.warn('[rpx] RPX_WS_LOGIN=off: kode developer berjalan dengan SET ROLE di koneksi server dan bisa keluar dari role workspace. Hanya untuk darurat.');
   }
   app.addHook('onClose', async () => { await closeUserLogins(opts.pool); });
   // built-in texts follow the application's language for the whole request (set in resolveApp)
   app.addHook('onRequest', (_req, _reply, done) => { runWithUi(done); });
   app.register(formbody);
   // multipart only for page forms with a file item; the parts are read in that route, after the session check
   app.register(multipart);
   app.register(cookie);
   app.register(rateLimit, { global: false });
   const loginLimit = { max: opts.loginRateLimit ?? 20, timeWindow: '1 minute' };

   app.addHook('onSend', async (_req, reply, payload) => {
      reply.header('Content-Security-Policy',
         "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; form-action 'self'; frame-ancestors 'self'; base-uri 'none'");
      reply.header('X-Content-Type-Options', 'nosniff');
      reply.header('Referrer-Policy', 'same-origin');
      if (!reply.getHeader('Cache-Control')) reply.header('Cache-Control', 'no-store');
      return payload;
   });

   const html = (reply: FastifyReply, body: string, status = 200) => reply.code(status).type('text/html; charset=utf-8').send(body);

   // routes live in a child plugin so that they are added after @fastify/rate-limit has loaded
   app.register(async (app) => {
   // ---------- static assets ----------
   app.get('/static/*', async (req, reply) => {
      const rel = normalize((req.params as { '*': string })['*']).replace(/^([./\\])+/, '');
      const file = join(STATIC_DIR, rel);
      const ext = rel.slice(rel.lastIndexOf('.'));
      if (!file.startsWith(STATIC_DIR) || !STATIC_TYPES[ext] || !existsSync(file)) return reply.code(404).send('Not found');
      // a versioned address (?v=, see assetUrl) never changes content; an address without a version is checked again hourly
      const versioned = typeof (req.query as Record<string, unknown>).v === 'string';
      reply.header('Cache-Control', versioned ? 'public, max-age=31536000, immutable' : 'public, max-age=3600');
      return reply.type(STATIC_TYPES[ext]).send(readFileSync(file));
   });

   // ---------- builder (Phase 2) ----------
   if (opts.builderHosts) {
      const allowed = new Set(opts.builderHosts);
      // the raw Host header, not X-Forwarded-Host: a client can add that header, but cannot choose the Host the edge routed on
      app.addHook('onRequest', async (req, reply) => {
         if (!/^\/builder(\/|\?|$)/.test(req.url)) return;
         const host = String(req.headers.host ?? '').toLowerCase().replace(/:\d+$/, '');
         if (!allowed.has(host)) return html(reply, errorPage(404, T('Halaman tidak ditemukan'), T('Alamat yang Anda buka tidak ada.'), null).value, 404);
      });
   }
   registerBuilder(app, { pool: opts.pool, secureCookies: opts.secureCookies ?? false, loginLimit });

   app.get('/healthz', async () => {
      await opts.pool.query('select 1');
      return { ok: true };
   });

   // ---------- helpers ----------
   async function resolveApp(req: FastifyRequest): Promise<AppDef> {
      const { ws, app: alias } = req.params as { ws: string; app: string };
      const def = await loadApp(opts.pool, ws, alias);
      if (!def) throw new HttpError(404, T('Aplikasi tidak ditemukan'), T('Aplikasi "%0" tidak ada di workspace "%1".', alias, ws));
      const lang = pickLang(def.i18n, req.cookies[LANG_COOKIE], req.headers['accept-language']);
      setUiLang(lang, def.i18n.translations[lang]);
      setUiTheme(themed(def.theme) ? `${appBase(def)}/theme.css?v=${themeVersion(def.theme)}` : null);
      setUiScript(def.javascript ? `${appBase(def)}/app.js?v=${def.javascriptVersion}` : null);
      return localize(def, lang);
   }

   function resolvePage(appDef: AppDef, raw: string): PageDef {
      const no = /^\d+$/.test(raw) ? Number(raw) : appDef.pageAliases.get(raw);
      const page = no === undefined ? undefined : appDef.pages.get(no);
      if (!page) throw new HttpError(404, T('Halaman tidak ditemukan'), T('Halaman "%0" tidak ada di aplikasi ini.', raw));
      return page;
   }

   function setSessionCookie(reply: FastifyReply, appDef: AppDef, s: Session) {
      reply.setCookie(cookieName(appDef), s.id, {
         path: cookiePath(appDef), httpOnly: true, sameSite: 'lax', secure: opts.secureCookies ?? false,
      });
   }

   async function sessionFor(req: FastifyRequest, reply: FastifyReply, appDef: AppDef): Promise<Session> {
      const existing = await loadSession(opts.pool, appDef, req.cookies[cookieName(appDef)]);
      if (existing) return existing;
      const s = await createSession(opts.pool, appDef);
      setSessionCookie(reply, appDef, s);
      return s;
   }

   function loginUrl(appDef: AppDef, returnTo?: string, info?: string): string {
      const q = new URLSearchParams();
      if (returnTo) q.set('return', returnTo);
      if (info) q.set('info', info);
      const qs = q.toString();
      return `${appBase(appDef)}/login${qs ? `?${qs}` : ''}`;
   }

   function safeReturn(appDef: AppDef, r: unknown): string {
      const base = appBase(appDef) + '/';
      return typeof r === 'string' && r.startsWith(base) && !r.includes('//', 1) && !r.startsWith(`${base}login`) ? r : `${base}${appDef.homePage}`;
   }


   // ---------- login / logout ----------
   function renderLogin(appDef: AppDef, s: Session, a: { username?: string; error?: string | null; info?: string | null; returnTo: string }) {
      const sso = appDef.oidc
         ? { label: appDef.oidc.buttonLabel || T('Masuk dengan akun organisasi'), href: `${appBase(appDef)}/oidc/start?${new URLSearchParams({ return: a.returnTo })}` }
         : null;
      return loginPage({ appName: appDef.name, logo: appDef.theme.logo, action: `${appBase(appDef)}/login`, csrf: s.csrf, username: a.username ?? '',
         error: a.error ?? null, info: a.info ?? null, returnTo: a.returnTo, sso, showForm: builtinAllowed(appDef),
         lang: appDef.lang, langs: langLinks(appDef, `${appBase(appDef)}/login?${new URLSearchParams({ return: a.returnTo })}`) }).value;
   }
   const dialogParent = (appDef: AppDef, page: PageDef) => page.breadcrumbParent ?? appDef.homePage;
   const builtinAllowed = (appDef: AppDef) => appDef.authScheme === 'builtin_accounts' || !!appDef.oidc?.allowBuiltin;
   const LOGIN_INFO: Record<string, string> = {
      get expired() { return T('Sesi Anda berakhir. Silakan masuk lagi.'); },
      get logout() { return T('Anda sudah keluar.'); },
   };

   // the language a user chose: remembered in a cookie for this application (also before signing in), then back
   // the application's theme: design tokens from its spec (theme.ts); public like the design system, so the login page has it
   app.get('/r/:ws/:app/theme.css', async (req, reply) => {
      const appDef = await resolveApp(req);
      const v = (req.query as Record<string, unknown>).v;
      reply.header('Cache-Control', v === themeVersion(appDef.theme) ? 'public, max-age=31536000, immutable' : 'public, max-age=300');
      return reply.type('text/css; charset=utf-8').send(themeCss(appDef.theme));
   });

   // the application's JavaScript file (spec javascript): developer code like its PL/pgSQL, public like theme.css; served
   // from this origin so script-src 'self' allows it without loosening the CSP
   app.get('/r/:ws/:app/app.js', async (req, reply) => {
      const appDef = await resolveApp(req);
      if (!appDef.javascript) throw new HttpError(404, T('Halaman tidak ditemukan'), T('Aplikasi ini tidak punya file JavaScript.'));
      const v = (req.query as Record<string, unknown>).v;
      reply.header('Cache-Control', v === appDef.javascriptVersion ? 'public, max-age=31536000, immutable' : 'public, max-age=300');
      return reply.type('text/javascript; charset=utf-8').send(appDef.javascript);
   });

   app.get('/r/:ws/:app/language', async (req, reply) => {
      const appDef = await resolveApp(req);
      const q = req.query as Record<string, unknown>;
      const code = typeof q.l === 'string' && appDef.i18n.available.includes(q.l) ? q.l : null;
      if (!code) throw new HttpError(400, T('Bahasa tidak tersedia'), T('Aplikasi ini tidak menyediakan bahasa itu.'));
      reply.setCookie(LANG_COOKIE, code, { path: cookiePath(appDef), httpOnly: true, sameSite: 'lax', secure: opts.secureCookies ?? false, maxAge: 365 * 24 * 3600 });
      const back = typeof q.return === 'string' && q.return.startsWith(`${appBase(appDef)}/login`) && !q.return.includes('//')
         ? q.return : safeReturn(appDef, q.return);
      return reply.redirect(back, 303);
   });

   app.get('/r/:ws/:app/login', async (req, reply) => {
      const appDef = await resolveApp(req);
      const s = await sessionFor(req, reply, appDef);
      const q = req.query as Record<string, string>;
      return html(reply, renderLogin(appDef, s, { info: LOGIN_INFO[q.info] ?? null, returnTo: safeReturn(appDef, q.return) }));
   });

   async function signIn(reply: FastifyReply, appDef: AppDef, guest: Session, user: { id: string; username: string; groups?: string[] }, returnTo: string) {
      await opts.pool.query('update rpx.app_users set failed_logins = 0, last_login = now() where id = $1', [user.id]);
      // new session id after login (session fixation), the guest session is discarded
      const fresh = await createSession(opts.pool, appDef, user);
      await deleteSession(opts.pool, guest.id);
      setSessionCookie(reply, appDef, fresh);
      return reply.redirect(returnTo, 303);
   }

   app.post('/r/:ws/:app/login', { config: { rateLimit: loginLimit } }, async (req, reply) => {
      const appDef = await resolveApp(req);
      if (!builtinAllowed(appDef)) throw new HttpError(403, T('Tidak tersedia'), T('Aplikasi ini hanya menerima masuk lewat SSO.'));
      const body = req.body as Record<string, string>;
      const s = await loadSession(opts.pool, appDef, req.cookies[cookieName(appDef)]);
      if (!s || !safeEqual(s.csrf, body.__csrf)) return reply.redirect(loginUrl(appDef, safeReturn(appDef, body.return), 'expired'), 303);
      const username = String(body.username ?? '').trim();
      const password = String(body.password ?? '');
      const u = await opts.pool.query(
         `select id, username, pwd_hash, locked, failed_logins, groups from rpx.app_users where workspace_id = $1 and username = $2`,
         [appDef.workspaceId, username]);
      const user = u.rows[0];
      const ok = await verifyPassword(user?.pwd_hash ?? await getDummyHash(), password).catch(() => false);
      const fail = (msg: string) => html(reply, renderLogin(appDef, s, { username, error: msg, returnTo: safeReturn(appDef, body.return) }), 401);
      if (!user || !user.pwd_hash) return fail(T('Nama pengguna atau kata sandi salah.'));
      if (user.locked) return fail(T('Akun ini dikunci. Hubungi administrator aplikasi.'));
      if (!ok) {
         const r = await opts.pool.query(
            `update rpx.app_users set failed_logins = failed_logins + 1, locked = failed_logins + 1 >= $2
             where id = $1 returning locked`, [user.id, MAX_FAILED_LOGINS]);
         return fail(r.rows[0].locked ? T('Terlalu banyak percobaan gagal. Akun dikunci.') : T('Nama pengguna atau kata sandi salah.'));
      }
      return signIn(reply, appDef, s, { id: user.id, username: user.username, groups: user.groups }, safeReturn(appDef, body.return));
   });

   // ---------- OIDC (SSO) ----------
   function publicBase(req: FastifyRequest): string {
      return (opts.publicUrl ?? `${req.protocol}://${req.host}`).replace(/\/$/, '');
   }
   const OIDC_KEYS = ['__oidc_state', '__oidc_nonce', '__oidc_verifier', '__oidc_return'];

   async function oidcSetup(appDef: AppDef) {
      if (!appDef.oidc) throw new HttpError(404, T('Tidak tersedia'), T('Aplikasi ini tidak memakai SSO.'));
      try {
         return await oidcConfiguration(appDef.oidc, opts.allowInsecureOidc ?? false);
      } catch (e) {
         if (e instanceof OidcSetupError) throw new HttpError(500, T('Konfigurasi SSO belum lengkap'), e.message);
         throw new HttpError(502, T('Penyedia identitas tidak dapat dihubungi'), T('Coba lagi beberapa saat lagi atau hubungi administrator.'));
      }
   }

   app.get('/r/:ws/:app/oidc/start', { config: { rateLimit: loginLimit } }, async (req, reply) => {
      const appDef = await resolveApp(req);
      const cfg = await oidcSetup(appDef);
      const s = await sessionFor(req, reply, appDef);
      const start = await startLogin(cfg, appDef.oidc!, `${publicBase(req)}${appBase(appDef)}/oidc/callback`);
      await saveState(opts.pool, s, {
         __oidc_state: start.state, __oidc_nonce: start.nonce, __oidc_verifier: start.verifier,
         __oidc_return: safeReturn(appDef, (req.query as Record<string, string>).return),
      });
      return reply.redirect(start.url, 303);
   });

   app.get('/r/:ws/:app/oidc/callback', { config: { rateLimit: loginLimit } }, async (req, reply) => {
      const appDef = await resolveApp(req);
      const cfg = await oidcSetup(appDef);
      const s = await loadSession(opts.pool, appDef, req.cookies[cookieName(appDef)]);
      const st = (k: string) => s?.state.get(k) ?? null;
      if (!s || !st('__oidc_state') || !st('__oidc_verifier') || !st('__oidc_nonce')) {
         return reply.redirect(loginUrl(appDef, undefined, 'expired'), 303);
      }
      const returnTo = safeReturn(appDef, st('__oidc_return'));
      const checks = { state: st('__oidc_state')!, nonce: st('__oidc_nonce')!, verifier: st('__oidc_verifier')! };
      // one-time use, whatever happens next
      await saveState(opts.pool, s, Object.fromEntries(OIDC_KEYS.map(k => [k, null])));
      const fail = (msg: string, status = 401) => html(reply, renderLogin(appDef, s, { error: msg, returnTo }), status);

      const q = req.query as Record<string, string>;
      if (q.error) {
         req.log.warn({ oidcError: q.error }, 'oidc error from IdP');
         return fail(q.error === 'access_denied' ? T('Masuk dibatalkan di penyedia identitas.') : T('Penyedia identitas menolak permintaan masuk.'));
      }
      let claims: Record<string, unknown>;
      try {
         claims = await finishLogin(cfg, new URL(`${publicBase(req)}${req.url}`), checks);
      } catch (e) {
         req.log.warn({ err: (e as Error).message }, 'oidc code exchange failed');
         return fail(T('Verifikasi masuk dari penyedia identitas gagal. Silakan coba lagi.'));
      }
      const id = identityFrom(appDef.oidc!, claims);
      if ('rejected' in id) return fail(id.rejected, 403);

      const found = await opts.pool.query(
         `select id, username, locked, groups from rpx.app_users where workspace_id = $1 and oidc_issuer = $2 and oidc_subject = $3`,
         [appDef.workspaceId, id.issuer, id.subject]);
      let user = found.rows[0] as { id: string; username: string; locked: boolean; groups: string[] } | undefined;
      if (!user) {
         if (!appDef.oidc!.provision) return fail(T('Akun Anda belum didaftarkan untuk aplikasi ini. Hubungi administrator.'), 403);
         const ins = await opts.pool.query(
            `insert into rpx.app_users (workspace_id, username, email, oidc_issuer, oidc_subject, groups)
             values ($1, $2, $3, $4, $5, $6)
             on conflict (workspace_id, username) do nothing
             returning id, username, locked, groups`,
            [appDef.workspaceId, id.username, id.email, id.issuer, id.subject, id.groups ?? []]);
         if (!ins.rowCount) {
            // the name is taken by a local account: never merge identities silently
            return fail(T('Nama pengguna "%0" sudah dipakai akun lain di workspace ini. Hubungi administrator.', id.username), 409);
         }
         user = ins.rows[0];
      } else if (id.groups) {
         await opts.pool.query('update rpx.app_users set groups = $2, email = coalesce($3, email) where id = $1', [user.id, id.groups, id.email]);
         user.groups = id.groups;
      }
      if (user!.locked) return fail(T('Akun ini dikunci. Hubungi administrator aplikasi.'), 403);
      return signIn(reply, appDef, s, { id: user!.id, username: user!.username, groups: user!.groups }, returnTo);
   });

   app.post('/r/:ws/:app/logout', async (req, reply) => {
      const appDef = await resolveApp(req);
      const s = await loadSession(opts.pool, appDef, req.cookies[cookieName(appDef)]);
      const body = req.body as Record<string, string>;
      if (s && safeEqual(s.csrf, body.__csrf)) await deleteSession(opts.pool, s.id);
      reply.clearCookie(cookieName(appDef), { path: cookiePath(appDef) });
      return reply.redirect(loginUrl(appDef, undefined, 'logout'), 303);
   });

   // ---------- show / accept ----------
   // Called by rpx.js while the user is working in a page (typing in a long form), so that the idle timeout counts
   // from the last activity, not from the last page load. loadSession refreshes last_seen_at; nothing else changes.
   app.get('/r/:ws/:app/keepalive', async (req, reply) => {
      const appDef = await resolveApp(req);
      const s = await loadSession(opts.pool, appDef, req.cookies[cookieName(appDef)]);
      return reply.code(s ? 204 : 401).send();
   });

   app.get('/r/:ws/:app', async (req, reply) => {
      const appDef = await resolveApp(req);
      return reply.redirect(`${appBase(appDef)}/${appDef.homePage}`, 302);
   });

   app.get('/r/:ws/:app/:page', async (req, reply) => {
      const appDef = await resolveApp(req);
      const page = resolvePage(appDef, (req.params as { page: string }).page);
      const session = await sessionFor(req, reply, appDef);
      const query = req.query as Record<string, string>;
      const dialog = query.dialog === '1';
      if (page.requiresAuth && !session.appUserId) {
         if (dialog) return html(reply, dialogTopRedirect(loginUrl(appDef, `${appBase(appDef)}/${dialogParent(appDef, page)}`, 'expired')).value);
         return reply.redirect(loginUrl(appDef, req.url), 303);
      }
      const ctx: Ctx = { pool: opts.pool, secret: opts.secret, app: appDef, session, dev: dialog ? undefined : await devFor(opts.pool, req, appDef), debug: debugFor(session) };
      const hasArgs = Object.keys(query).some(k => k === 'clear' || /^[A-Z]/.test(k));
      await applyUrlArgs(ctx, page, query);
      // drop the item arguments from the address bar after applying them (bookmark-safe, no stale checksums)
      if (hasArgs) {
         const rest = new URLSearchParams(Object.entries(query).filter(([k]) => /^p_/.test(k) || k === 'dialog' || k.includes('__')));
         const qs = rest.toString();
         return reply.redirect(`${appBase(appDef)}/${page.no}${qs ? `?${qs}` : ''}`, 303);
      }
      const rs: RenderState = { runBeforeHeader: true, query, dialog };
      // a report or facet command (sort, filter, facet value, ...) is told apart from opening the page
      const command = Object.keys(query).some(k => k.includes('__')) ? 'perintah laporan' : null;
      const out = await tracked(ctx, page, 'show', command, () => renderPage(ctx, page, rs), () => 200);
      // report commands (add filter, sort, ...) are applied once; the address bar keeps a clean, reloadable URL
      if (rs.irParamsApplied) return reply.redirect(`${appBase(appDef)}/${page.no}${dialog ? '?dialog=1' : ''}`, 303);
      return html(reply, out);
   });

   app.get('/r/:ws/:app/:page/region/:sid/download', async (req, reply) => {
      const appDef = await resolveApp(req);
      const page = resolvePage(appDef, (req.params as { page: string }).page);
      const session = await loadSession(opts.pool, appDef, req.cookies[cookieName(appDef)]);
      if (!session || (page.requiresAuth && !session.appUserId)) return reply.redirect(loginUrl(appDef, `${appBase(appDef)}/${page.no}`, 'expired'), 303);
      const sid = (req.params as { sid: string }).sid;
      const region = page.regions.find(r => r.staticId === sid && (r.type === 'interactive_report' || r.type === 'interactive_grid'));
      if (!region) throw new HttpError(404, T('Laporan tidak ditemukan'), T('Unduhan hanya tersedia untuk interactive report dan interactive grid.'));
      const format = (req.query as Record<string, string>).format === 'xlsx' ? 'xlsx' : 'csv';
      const ctx: Ctx = { pool: opts.pool, secret: opts.secret, app: appDef, session };
      const t0 = performance.now();
      const logDownload = (status: number, error: string | null) => activityDays() > 0 ? recordActivity(opts.pool, {
         appId: appDef.id, pageNo: page.no, kind: 'download', request: `${region.staticId} ${format}`, username: session.username ?? null,
         sessionId: session.id, status, elapsedMs: performance.now() - t0, error }) : Promise.resolve();
      const c = await connectUserCode(opts.pool, appDef.dbRole);
      const ev = new Evaluator(c, ctx);
      let data: Awaited<ReturnType<typeof downloadRows>>;
      try {
         await c.query('begin');
         await enterUserCode(c, { dbRole: appDef.dbRole, parsingSchema: appDef.parsingSchema, items: bindValues(appDef, session),
            appUser: session.username, appAlias: appDef.alias, sessionId: session.id, timezone: appDef.timezone });
         const denial = await ev.pageDenial(page);
         if (denial) throw new HttpError(403, T('Akses ditolak'), denial.errorMsg);
         if (!(await ev.allows(region))) throw new HttpError(403, T('Akses ditolak'), T('Anda tidak berhak mengunduh laporan ini.'));
         data = region.type === 'interactive_grid' ? await gridDownloadRows(c, ctx, ev, page, region) : await downloadRows(c, ctx, region);
      } catch (e) {
         await logDownload(e instanceof HttpError ? e.status : 500, errorText(e));
         throw e;
      } finally {
         await c.query('rollback').catch(() => {});
         c.release();
      }
      await logDownload(200, data.truncated ? `Dipotong pada ${region.maxDownloadRows} baris` : null);
      await ev.flush();
      const stamp = new Date().toISOString().slice(0, 10);
      const name = `${appDef.alias}-${region.staticId}-${stamp}.${format}`;
      reply.header('Content-Disposition', `attachment; filename="${name}"`);
      if (data.truncated) reply.header('X-Rpx-Truncated', String(region.maxDownloadRows));
      return format === 'xlsx'
         ? reply.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').send(toXlsx(data.cols, data.rows, region.title ?? region.staticId))
         : reply.type('text/csv; charset=utf-8').send(toCsv(data.cols, data.rows));
   });

   // saved reports of an interactive report: save the current settings as a report, change, rename or delete one
   app.post('/r/:ws/:app/:page/region/:sid/report', async (req, reply) => {
      const appDef = await resolveApp(req);
      const page = resolvePage(appDef, (req.params as { page: string }).page);
      const sid = (req.params as { sid: string }).sid;
      const region = page.regions.find(r => r.staticId === sid && (r.type === 'interactive_report' || r.type === 'interactive_grid'));
      if (!region) throw new HttpError(404, T('Laporan tidak ditemukan'), T('Laporan tersimpan hanya tersedia untuk interactive report dan interactive grid.'));
      const back = `${appBase(appDef)}/${page.no}#${sid}`;
      const session = await loadSession(opts.pool, appDef, req.cookies[cookieName(appDef)]);
      if (!session || (page.requiresAuth && !session.appUserId)) return reply.redirect(loginUrl(appDef, `${appBase(appDef)}/${page.no}`, 'expired'), 303);
      const body = (req.body ?? {}) as Record<string, string>;
      if (!safeEqual(session.csrf, typeof body.__csrf === 'string' ? body.__csrf : undefined)) {
         throw new HttpError(403, T('Formulir kedaluwarsa'), T('Formulir ini berasal dari sesi lain atau sudah kedaluwarsa. Muat ulang halaman lalu coba lagi.'));
      }
      const str = (k: string) => (typeof body[k] === 'string' ? body[k] : '');
      const ctx: Ctx = { pool: opts.pool, secret: opts.secret, app: appDef, session, dev: await devFor(opts.pool, req, appDef) };
      const c = await connectUserCode(opts.pool, appDef.dbRole);
      const ev = new Evaluator(c, ctx);
      let rights: Awaited<ReturnType<typeof reportRights>>;
      try {
         // the same access as the report itself: the page and the region must be open to this user
         await c.query('begin');
         await enterUserCode(c, { dbRole: appDef.dbRole, parsingSchema: appDef.parsingSchema, items: bindValues(appDef, session),
            appUser: session.username, appAlias: appDef.alias, sessionId: session.id, timezone: appDef.timezone });
         const denial = await ev.pageDenial(page);
         if (denial) throw new HttpError(403, T('Akses ditolak'), denial.errorMsg);
         if (!(await ev.allows(region))) throw new HttpError(403, T('Akses ditolak'), T('Anda tidak berhak memakai laporan ini.'));
         rights = await reportRights(ev, ctx, region);
      } finally {
         await c.query('rollback').catch(() => {});
         c.release();
      }
      await ev.flush();
      const reports = await listReports(ctx, region);
      const st = await irState(ctx, region, reports);
      const id = str('report');
      const primaryAfter = () => {
         const p = reports.find(x => x.kind === 'primary' && x.id !== id);
         return p ? { ...initial(region), ...p.settings, page: 1, report: null } : initial(region);
      };
      const out = await reportAction(ctx, region, rights, st, reports,
         { action: str('action'), report: id, name: str('name'), kind: str('kind'), default: str('default') }, primaryAfter);
      const changes: Record<string, string | null> = { [stateKey(region)]: JSON.stringify(out.state) };
      if (out.ok) changes[okMessageKey(region)] = out.ok;
      if (out.problem) changes[`__irmsg_${region.staticId}`] = out.problem;
      await saveState(opts.pool, session, changes);
      return reply.redirect(back, 303);
   });

   // the image of a card or content row: only rows the region's query returns, with a key signed for this session
   app.get('/r/:ws/:app/:page/region/:sid/image', async (req, reply) => {
      const appDef = await resolveApp(req);
      const page = resolvePage(appDef, (req.params as { page: string }).page);
      const session = await loadSession(opts.pool, appDef, req.cookies[cookieName(appDef)]);
      if (!session || (page.requiresAuth && !session.appUserId)) throw new HttpError(401, T('Sesi berakhir'), T('Sesi Anda sudah berakhir. Muat ulang halaman lalu masuk lagi.'));
      const sid = (req.params as { sid: string }).sid;
      const region = page.regions.find(r => r.staticId === sid && (r.type === 'cards' || r.type === 'content_row') && r.display?.image);
      const q = req.query as Record<string, string | undefined>;
      if (!region || typeof q.k !== 'string' || q.k.length > 200) throw new HttpError(404, T('Gambar tidak ditemukan'), T('Gambar ini tidak ada.'));
      const ctx: Ctx = { pool: opts.pool, secret: opts.secret, app: appDef, session };
      const c = await connectUserCode(opts.pool, appDef.dbRole);
      const ev = new Evaluator(c, ctx);
      let img: Awaited<ReturnType<typeof collectionImage>>;
      try {
         await c.query('begin');
         await enterUserCode(c, { dbRole: appDef.dbRole, parsingSchema: appDef.parsingSchema, items: bindValues(appDef, session),
            appUser: session.username, appAlias: appDef.alias, sessionId: session.id, timezone: appDef.timezone });
         if (await ev.pageDenial(page)) throw new HttpError(403, T('Akses ditolak'), T('Anda tidak berhak membuka gambar ini.'));
         if (!(await ev.allows(region))) throw new HttpError(403, T('Akses ditolak'), T('Anda tidak berhak membuka gambar ini.'));
         img = await collectionImage(c, ctx, region, q.k, q.s);
      } finally {
         await c.query('rollback').catch(() => {});
         c.release();
      }
      await ev.flush();
      if (!img) throw new HttpError(404, T('Gambar tidak ditemukan'), T('Gambar ini tidak ada atau bukan gambar yang didukung.'));
      reply.header('Cache-Control', 'private, max-age=300');
      reply.header('Content-Disposition', 'inline');
      return reply.type(img.mime).send(img.data);
   });

   // the file stored for a file item of the row the form shows; always a download, never shown inline
   app.get('/r/:ws/:app/:page/file/:item', async (req, reply) => {
      const appDef = await resolveApp(req);
      const page = resolvePage(appDef, (req.params as { page: string }).page);
      const session = await loadSession(opts.pool, appDef, req.cookies[cookieName(appDef)]);
      if (!session || (page.requiresAuth && !session.appUserId)) throw new HttpError(401, T('Sesi berakhir'), T('Sesi Anda sudah berakhir. Muat ulang halaman lalu masuk lagi.'));
      const f = await storedFile({ pool: opts.pool, secret: opts.secret, app: appDef, session }, page, (req.params as { item: string }).item);
      const ascii = f.filename.replace(/[^\w.\- ]+/g, '_').slice(0, 120) || 'berkas';
      reply.header('Content-Disposition', `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(f.filename)}`);
      reply.header('Cache-Control', 'private, no-store');
      return reply.type(/^[\w.+-]+\/[\w.+-]+$/.test(f.mime) ? f.mime : 'application/octet-stream').send(f.data);
   });

   // popup LOV search (lov) and cascading list refresh (field): HTML fragments for rpx.js
   for (const what of ['lov', 'field'] as const) {
      app.get(`/r/:ws/:app/:page/${what}/:item`, async (req, reply) => {
         const appDef = await resolveApp(req);
         const page = resolvePage(appDef, (req.params as { page: string }).page);
         const session = await loadSession(opts.pool, appDef, req.cookies[cookieName(appDef)]);
         if (!session || (page.requiresAuth && !session.appUserId)) throw new HttpError(401, T('Sesi berakhir'), T('Sesi Anda sudah berakhir. Muat ulang halaman lalu masuk lagi.'));
         const ctx: Ctx = { pool: opts.pool, secret: opts.secret, app: appDef, session };
         const out = await itemEndpoint(ctx, page, (req.params as { item: string }).item, what, req.query as Record<string, unknown>);
         reply.header('Cache-Control', 'no-store');
         return html(reply, out);
      });
   }

   // developer toolbar: session state viewer and debug switch, only for a developer of this workspace (else: not found)
   app.get('/r/:ws/:app/:page/dev/session', async (req, reply) => {
      const appDef = await resolveApp(req);
      const page = resolvePage(appDef, (req.params as { page: string }).page);
      const dev = await devFor(opts.pool, req, appDef);
      if (!dev) throw new HttpError(404, T('Halaman tidak ditemukan'), T('Alamat ini hanya untuk developer workspace yang sudah masuk ke builder.'));
      const session = await loadSession(opts.pool, appDef, req.cookies[cookieName(appDef)]);
      if (!session) return reply.redirect(`${appBase(appDef)}/${page.no}`, 303);
      const rows = (names: string[]) => names.sort().map(n => {
         const def = appDef.itemsByName.get(n)?.item;
         return { name: n, value: session.state.get(n) ?? null, masked: def?.type === 'password' };
      });
      const keys = [...session.state.keys()];
      const visible = keys.filter(k => !k.startsWith('__'));
      const owner = (k: string) => appDef.itemsByName.get(k)?.page;
      const cols = await opts.pool.query<{ name: string; count: number; members: { seq: number; data: string }[] | null }>(
         `select c.collection_name as name
               , (select count(*)::int from rpx.collection_members m where m.session_id = c.session_id and m.collection_name = c.collection_name) as count
               , (select json_agg(json_build_object('seq', f.seq_id, 'data', f.data::text) order by f.seq_id)
                    from (select seq_id, data from rpx.collection_members m
                           where m.session_id = c.session_id and m.collection_name = c.collection_name
                           order by seq_id limit 20) f) as members
            from rpx.collections c where c.session_id = $1 order by c.collection_name`, [session.id]);
      reply.header('Cache-Control', 'no-store');
      return html(reply, sessionStatePage({
         appName: appDef.name, pageNo: page.no, backHref: `${appBase(appDef)}/${page.no}`,
         username: session.username, sessionShort: session.id.slice(0, 8), debugOn: session.debugLevel > 0,
         groups: [
            { title: `Item halaman ${page.no}`, rows: rows(visible.filter(k => owner(k) === page.no)) },
            { title: 'Item halaman lain', rows: rows(visible.filter(k => typeof owner(k) === 'number' && owner(k) !== page.no)) },
            { title: 'Item aplikasi dan lainnya', rows: rows(visible.filter(k => typeof owner(k) !== 'number')) },
         ],
         internal: keys.length - visible.length,
         collections: cols.rows.map(r => ({ name: r.name, count: r.count, members: r.members ?? [] })),
      }).value);
   });

   app.post('/r/:ws/:app/:page/dev/debug', async (req, reply) => {
      const appDef = await resolveApp(req);
      const page = resolvePage(appDef, (req.params as { page: string }).page);
      const dev = await devFor(opts.pool, req, appDef);
      if (!dev) throw new HttpError(404, T('Halaman tidak ditemukan'), T('Alamat ini hanya untuk developer workspace yang sudah masuk ke builder.'));
      const session = await loadSession(opts.pool, appDef, req.cookies[cookieName(appDef)]);
      if (!session) return reply.redirect(`${appBase(appDef)}/${page.no}`, 303);
      if (!safeEqual(session.csrf, ((req.body ?? {}) as Record<string, string>).__csrf)) {
         throw new HttpError(403, T('Formulir kedaluwarsa'), T('Formulir ini berasal dari sesi lain atau sudah kedaluwarsa. Muat ulang halaman lalu coba lagi.'));
      }
      await opts.pool.query('update rpx.sessions set debug_level = case when debug_level > 0 then 0 else 4 end where id = $1', [session.id]);
      return reply.redirect(`${appBase(appDef)}/${page.no}`, 303);
   });

   // dynamic actions: items to submit and execute_server_code (JSON for rpx.js)
   app.post('/r/:ws/:app/:page/da', async (req, reply) => {
      reply.header('Cache-Control', 'no-store');
      const appDef = await resolveApp(req);
      const page = resolvePage(appDef, (req.params as { page: string }).page);
      const session = await loadSession(opts.pool, appDef, req.cookies[cookieName(appDef)]);
      if (!session || (page.requiresAuth && !session.appUserId)) {
         return reply.code(401).send({ error: T('Sesi Anda sudah berakhir. Muat ulang halaman lalu masuk lagi.') });
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      if (!safeEqual(session.csrf, typeof body.__csrf === 'string' ? body.__csrf : undefined)) {
         return reply.code(403).send({ error: T('Halaman ini sudah kedaluwarsa. Muat ulang halaman lalu coba lagi.') });
      }
      try {
         const ctx: Ctx = { pool: opts.pool, secret: opts.secret, app: appDef, session, debug: debugFor(session) };
         const r = await tracked(ctx, page, 'da', typeof body.da === 'string' ? body.da : null, () => callDynamicAction(ctx, page, body), x => x.status, jsonProblem);
         return reply.code(r.status).send(r.body);
      } catch (e) {
         if (e instanceof HttpError) return reply.code(e.status).send({ error: e.message });
         throw e;
      }
   });

   // interactive grid: the changes of one grid, saved together (JSON for rpx.js)
   app.post('/r/:ws/:app/:page/region/:sid/grid', async (req, reply) => {
      reply.header('Cache-Control', 'no-store');
      const appDef = await resolveApp(req);
      const page = resolvePage(appDef, (req.params as { page: string }).page);
      const region = page.regions.find(x => x.staticId === (req.params as { sid: string }).sid && x.type === 'interactive_grid');
      if (!region) return reply.code(404).send({ error: T('Grid tidak ditemukan. Muat ulang halaman.') });
      const session = await loadSession(opts.pool, appDef, req.cookies[cookieName(appDef)]);
      if (!session || (page.requiresAuth && !session.appUserId)) {
         return reply.code(401).send({ error: T('Sesi Anda sudah berakhir. Muat ulang halaman lalu masuk lagi.') });
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      if (!safeEqual(session.csrf, typeof body.__csrf === 'string' ? body.__csrf : undefined)) {
         return reply.code(403).send({ error: T('Halaman ini sudah kedaluwarsa. Muat ulang halaman lalu coba lagi.') });
      }
      try {
         const ctx: Ctx = { pool: opts.pool, secret: opts.secret, app: appDef, session, debug: debugFor(session) };
         const r = await tracked(ctx, page, 'grid', region.staticId, () => saveGrid(ctx, page, region, body), x => x.status, jsonProblem);
         return reply.code(r.status).send(r.body);
      } catch (e) {
         if (e instanceof HttpError) return reply.code(e.status).send({ error: e.message });
         throw e;
      }
   });

   app.post('/r/:ws/:app/:page', async (req, reply) => {
      const appDef = await resolveApp(req);
      const page = resolvePage(appDef, (req.params as { page: string }).page);
      const session = await loadSession(opts.pool, appDef, req.cookies[cookieName(appDef)]);
      const dialog = (req.query as Record<string, string>).dialog === '1';
      // from inside a dialog the user goes back to the calling page after signing in again
      const target = `${appBase(appDef)}/${dialog ? dialogParent(appDef, page) : page.no}`;
      if (!session || (page.requiresAuth && !session.appUserId)) {
         const url = page.requiresAuth ? loginUrl(appDef, target, session ? undefined : 'expired') : target;
         return dialog ? html(reply, dialogTopRedirect(url).value) : reply.redirect(url, 303);
      }
      const multi = req.isMultipart() ? await readMultipart(req, page) : null;
      const body = (multi?.body ?? req.body ?? {}) as Record<string, string>;
      if (!safeEqual(session.csrf, body.__csrf)) {
         throw new HttpError(403, T('Formulir kedaluwarsa'), T('Formulir ini berasal dari sesi lain atau sudah kedaluwarsa. Muat ulang halaman lalu coba lagi.'));
      }
      const ctx: Ctx = { pool: opts.pool, secret: opts.secret, app: appDef, session, uploads: multi?.uploads,
                         dev: dialog ? undefined : await devFor(opts.pool, req, appDef), debug: debugFor(session) };
      const r = await tracked(ctx, page, 'accept', typeof body.REQUEST === 'string' ? body.REQUEST : null, () => acceptPage(ctx, page, body, dialog),
                               x => 'html' in x ? x.status : 303,
                               x => 'html' in x ? (x.status === 422 ? 'Isian ditolak validasi' : x.status === 409 ? 'Data sudah diubah sejak dibuka' : `Status ${x.status}`) : null);
      if ('closeDialog' in r) return html(reply, dialogClosed().value);
      if ('redirect' in r) {
         // a branch out of a dialog page (not a close) continues inside the dialog
         return reply.redirect(dialog ? `${r.redirect}${r.redirect.includes('?') ? '&' : '?'}dialog=1` : r.redirect, 303);
      }
      return html(reply, r.html, r.status);
   });

   });

   // ---------- errors (S27) ----------
   app.setErrorHandler((err, req, reply) => {
      const params = req.params as { ws?: string; app?: string } | undefined;
      const back = req.url.startsWith('/builder')
         ? (req.url.startsWith('/builder/apps/') ? '/builder/apps' : '/builder')
         : params?.ws && params.app ? `/r/${encodeURIComponent(params.ws)}/${encodeURIComponent(params.app)}` : null;
      if (err instanceof HttpError) {
         return html(reply, errorPage(err.status, err.title, err.message, back).value, err.status);
      }
      const code = (err as { statusCode?: number }).statusCode;
      if (code === 429) {
         return html(reply, errorPage(429, T('Terlalu banyak percobaan'), T('Tunggu sekitar satu menit lalu coba lagi.'), back).value, 429);
      }
      if (code && code >= 400 && code < 500) {
         return html(reply, errorPage(code, T('Permintaan tidak valid'), T('Permintaan tidak dapat diproses.'), back).value, code);
      }
      const ref = refOf(err);
      req.log.error({ err, ref }, 'unhandled error');
      if (!opts.logger) console.error(`[${ref}]`, err);
      return html(reply, errorPage(500, T('Terjadi kesalahan'), T('Permintaan tidak dapat diproses. Sebutkan kode referensi %0 saat melapor.', ref), back).value, 500);
   });
   app.setNotFoundHandler((req, reply) => html(reply, errorPage(404, T('Halaman tidak ditemukan'), T('Alamat yang Anda buka tidak ada.'), req.url.startsWith('/builder') ? '/builder' : null).value, 404));

   return app;
}
