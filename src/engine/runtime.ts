import { createHash } from 'node:crypto';
import type pg from 'pg';
import { translateBinds, wrapDoBlock } from './bind.ts';
import { itemsMessage, sign, urlMessage, verify } from './checksum.ts';
import { connectUserCode, enterUserCode, leaveUserCode, quoteIdent, quoteQualified, readUserCodeItems, toText } from './db.ts';
import { Evaluator, runComputations } from './guard.ts';
import { formatValue, renderInteractiveReport } from './ir.ts';
import { renderChart } from './chart.ts';
import { renderCollection, selectionProblem } from './collection.ts';
import { applyFacets, renderFacets } from './facets.ts';
import { isGridRowProcess, renderGrid } from './grid.ts';
import { absentMeansEmpty, checkValue, itemsHtml, postedValue, REMOVE_FILE, shownText, typeChecks, uploadProblem } from './items.ts';
import { attrIf, html, raw, type SafeHtml } from './html.ts';
import type { ButtonDef, DaActionDef, ItemDef, NavDef, PageDef, ProcessDef, RegionDef, Target, ValidationDef } from './model.ts';
import {
   AFTER_AUTH_KEY, bindValues, clearPages, consumeSubmitToken, FLASH_KEY, issueSubmitToken, NEW_SESSION_KEY, saveState, takeFlash,
} from './session.ts';
import { alert, devToolbar, dialogDocument, icon, shell, type LangLink } from './templates.ts';
import { langName } from './i18n.ts';
import { userMessage } from './errors.ts';
import { inSavepoint, pgMessage, runFunctionBody, runSql, substitute, syncItems, userCtx, values, type Ctx } from './usercode.ts';
import { T } from './ui-text.ts';

export type { Ctx } from './usercode.ts';
export { substitute } from './usercode.ts';

export class HttpError extends Error {
   readonly status: number;
   readonly title: string;
   constructor(status: number, title: string, message: string) {
      super(message);
      this.status = status;
      this.title = title;
   }
}

// ---------------------------------------------------------------------------
// URLs
// ---------------------------------------------------------------------------
/** the languages a user may switch to; the link remembers the choice (cookie) and comes back to `back` */
export function langLinks(app: Ctx['app'], back: string): LangLink[] {
   return app.i18n.available.map(code => ({
      code, name: langName(code), current: code === app.lang,
      href: `${appBase(app)}/language?${new URLSearchParams({ l: code, return: back })}`,
   }));
}

export function appBase(app: Ctx['app']): string {
   return `/r/${encodeURIComponent(app.workspace)}/${encodeURIComponent(app.alias)}`;
}

/** URL to a page; when it sets items it carries an HMAC checksum bound to the session. */
export function pageUrl(ctx: Ctx, page: number, items: Record<string, string> = {}, clear = '', extra: Record<string, string> = {}): string {
   const q = new URLSearchParams();
   if (clear) q.set('clear', clear);
   for (const k of Object.keys(items).sort()) q.set(k, items[k]);
   if (Object.keys(items).length) q.set('cs', sign(ctx.secret, ctx.session.salt, urlMessage(page, items, clear)));
   for (const [k, v] of Object.entries(extra)) q.set(k, v);
   const qs = q.toString();
   return `${appBase(ctx.app)}/${page}${qs ? `?${qs}` : ''}`;
}

/** #COL# substitution from a report row (case-insensitive column names). */
export function rowSubstitute(text: string, row: Record<string, string | null>): string {
   return text.replace(/#([A-Za-z_][A-Za-z0-9_$]*)#/g, (m, col: string) => {
      const key = col.toUpperCase();
      return key in row ? row[key] ?? '' : m;
   });
}

export function targetUrl(ctx: Ctx, t: Target, row?: Record<string, string | null>): string {
   const vals = values(ctx);
   const items: Record<string, string> = {};
   for (const [k, v] of Object.entries(t.items ?? {})) {
      items[k] = substitute(row ? rowSubstitute(v, row) : v, vals, false);
   }
   return pageUrl(ctx, t.page, items, t.clear_cache ?? '');
}

/** Extra attributes for a link to a modal page: rpx.js opens it in a dialog (without JS it opens as a page). */
export function dialogAttrs(ctx: Ctx, t: Target): SafeHtml {
   const target = ctx.app.pages.get(t.page);
   if (!target || target.mode !== 'modal') return html``;
   return html` data-dialog="${target.dialogSize}" data-dialog-title="${substitute(target.title ?? target.name, values(ctx), false)}"`;
}

/** Where a page without JS returns to when its dialog is closed: the breadcrumb parent, else home. */
function dialogReturnPage(ctx: Ctx, page: PageDef): number {
   return page.breadcrumbParent ?? ctx.app.homePage;
}

// ---------------------------------------------------------------------------
// Form state: which items and buttons were rendered, plus the values of protected hidden items.
// Signed into the form, so a POST can only set items the user was shown and only press buttons
// they were offered (conditions / authorization decided at render time), and cannot change hidden values.
// ---------------------------------------------------------------------------
/** what the browser got: items, buttons (allowed REQUEST values) and dynamic actions (may call the DA endpoint) */
interface Rendered { items: Set<string>; buttons: Set<string>; das?: Set<string> }

function formStateMessage(page: PageDef, names: { i: string[]; b: string[]; d?: string[] }, protectedVals: Record<string, string | null>): string {
   return `fs|${page.no}|${JSON.stringify(names)}|${itemsMessage(page.no, protectedVals)}`;
}
// a content row selection is changed by the user on purpose: its keys are checked against the query instead
const isProtectedHidden = (it: ItemDef) => it.type === 'hidden' && it.protection !== 'unrestricted' && !it.selectionOf;

function formState(ctx: Ctx, page: PageDef, rendered: Rendered): string {
   const names = { i: [...rendered.items].sort(), b: [...rendered.buttons].sort(), d: [...rendered.das ?? []].sort() };
   const prot: Record<string, string | null> = {};
   for (const it of page.items) if (rendered.items.has(it.name) && isProtectedHidden(it)) prot[it.name] = ctx.session.state.get(it.name) ?? null;
   const payload = Buffer.from(JSON.stringify(names)).toString('base64url');
   return `${payload}.${sign(ctx.secret, ctx.session.salt, formStateMessage(page, names, prot))}`;
}

function readFormState(ctx: Ctx, page: PageDef, body: Record<string, string>): Rendered {
   const bad = () => new HttpError(403, T('Checksum tidak cocok'), T('Nilai tersembunyi di formulir ini diubah. Muat ulang halaman lalu coba lagi.'));
   const [payload, sig] = String(body.__ps ?? '').split('.');
   let names: { i: string[]; b: string[]; d?: string[] };
   try {
      names = JSON.parse(Buffer.from(payload ?? '', 'base64url').toString());
      if (!Array.isArray(names.i) || !Array.isArray(names.b) || (names.d !== undefined && !Array.isArray(names.d))) throw new Error();
   } catch {
      throw bad();
   }
   const prot: Record<string, string | null> = {};
   for (const it of page.items) {
      if (names.i.includes(it.name) && isProtectedHidden(it)) prot[it.name] = body[it.name] === '' || body[it.name] === undefined ? null : body[it.name];
   }
   if (!verify(ctx.secret, ctx.session.salt, formStateMessage(page, names, prot), sig)) throw bad();
   return { items: new Set(names.i), buttons: new Set(names.b), das: new Set(names.d ?? []) };
}

// ---------------------------------------------------------------------------
// SHOW (GET)
// ---------------------------------------------------------------------------
export interface RenderState {
   errors?: { item: string | null; message: string }[];
   processError?: { title: string; detail: string };
   runBeforeHeader: boolean;
   /** signed row-version tokens per form region (static id), carried through re-renders */
   rowVersions?: Record<string, string>;
   query?: Record<string, string>;
   /** rendered inside the dialog iframe of the calling page */
   dialog?: boolean;
   /** set while rendering: an interactive report applied search/sort/filter parameters from the URL */
   irParamsApplied?: boolean;
}

/** Apply URL arguments (clear cache + item values) after checking the checksum. */
export async function applyUrlArgs(ctx: Ctx, page: PageDef, query: Record<string, string>): Promise<void> {
   const clear = query.clear ?? '';
   if (clear && !/^[0-9]+(,[0-9]+)*$/.test(clear)) throw new HttpError(400, T('Permintaan tidak valid'), T('Parameter clear tidak valid.'));
   const items: Record<string, string> = {};
   for (const [k, v] of Object.entries(query)) {
      if (!/^[A-Z][A-Z0-9_]*$/.test(k)) continue;
      const def = ctx.app.itemsByName.get(k);
      if (!def) throw new HttpError(400, T('Permintaan tidak valid'), T('Item %0 tidak dikenal.', k));
      if (def.item.protection === 'restricted') throw new HttpError(403, T('Akses ditolak'), T('Item %0 tidak boleh diisi dari URL.', k));
      items[k] = v;
   }
   const needsChecksum = Object.keys(items).some(k => ctx.app.itemsByName.get(k)!.item.protection !== 'unrestricted');
   if (needsChecksum && !verify(ctx.secret, ctx.session.salt, urlMessage(page.no, items, clear), query.cs)) {
      throw new HttpError(403, T('Checksum tidak cocok'),
         T('Tautan ini diubah atau berasal dari sesi lain. Buka kembali halaman lewat menu aplikasi.'));
   }
   if (clear) await clearPages(ctx.pool, ctx.session, ctx.app, clear.split(',').map(Number));
   await saveState(ctx.pool, ctx.session, items);
}

export interface View {
   ctx: Ctx;
   page: PageDef;
   ev: Evaluator;
   rs: RenderState;
   rendered: Rendered;
   /** target page -> allowed, so links/buttons to pages the user may not open are not offered */
   allowed: Map<number, boolean>;
   /** GET forms of interactive reports; rendered after the page's POST form (forms cannot nest) */
   extraForms: SafeHtml[];
   /** defined_by_da buttons that were rendered (their click dynamic actions are sent to the browser) */
   daButtons?: Set<string>;
   /** session state to persist after rendering */
   changes: Record<string, string | null>;
}

export async function canOpen(v: View, no: number): Promise<boolean> {
   if (!v.allowed.has(no)) v.allowed.set(no, await v.ev.pageAllowed(no));
   return v.allowed.get(no)!;
}

export async function renderPage(ctx: Ctx, page: PageDef, rs: RenderState): Promise<string> {
   const flash = await takeFlash(ctx.pool, ctx.session);
   const c = await connectUserCode(ctx.pool, ctx.app.dbRole);
   const untrace = ctx.debug?.trace(c);
   const stateChanges: Record<string, string | null> = {};
   const problems: string[] = [];
   let regionsHtml: { region: RegionDef; html: SafeHtml }[] = [];
   let nav: NavDef[] = [];
   let headerButtons: SafeHtml[] = [];
   let parentAllowed = false;
   let daJson = '';
   const rendered: Rendered = { items: new Set(), buttons: new Set() };
   const ev = new Evaluator(c, ctx);
   const v: View = { ctx, page, ev, rs, rendered, allowed: new Map(), extraForms: [], changes: stateChanges };
   const dbg = ctx.debug;
   dbg?.log('page', `Halaman ${page.no} "${page.name}" ${rs.runBeforeHeader ? 'dibuka' : 'ditampilkan ulang setelah dikirim'}${rs.dialog ? ' (dialog)' : ''}`);
   try {
      await c.query('begin');
      await enterUserCode(c, userCtx(ctx));

      // 1. authorization: application scheme, then page scheme
      const denial = await ev.pageDenial(page);
      if (denial) { dbg?.log('authorization', `Akses ditolak: ${denial.errorMsg}`); throw new HttpError(403, T('Akses ditolak'), denial.errorMsg); }

      // 2. once per session: application computations
      const st = ctx.session.state;
      const app = ctx.app.computations;
      const runApp = async (point: string, flag: string, done: string | null) => {
         const r = await runComputations(ev, app.filter(x => x.point === point));
         Object.assign(stateChanges, r.changes, { [flag]: done });
         problems.push(...r.errors);
      };
      if (st.get(NEW_SESSION_KEY) !== 'Y') await runApp('on_new_session', NEW_SESSION_KEY, 'Y');
      if (st.get(AFTER_AUTH_KEY) === 'pending') await runApp('after_authentication', AFTER_AUTH_KEY, null);

      // 3. before header: form init, item defaults, then computations (so they can use the fetched row)
      if (rs.runBeforeHeader) {
         for (const p of page.processes.filter(p => p.point === 'before_header')) {
            if (p.type !== 'form_init' || !(await ev.holds(p.condition))) continue;
            const t0 = dbg?.elapsed ?? 0;
            const r = await inSavepoint(c, () => formInit(c, ctx, page, p));
            dbg?.log(`process ${p.name}`, `form_init ${r.ok ? `selesai: ${Object.keys(r.value.values).join(', ') || 'baris baru'}` : `gagal: ${pgMessage(r.error)}`} (${((dbg?.elapsed ?? 0) - t0).toFixed(1)} ms)`);
            if (!r.ok) { problems.push(T('Data tidak dapat dimuat: %0', pgMessage(r.error))); continue; }
            for (const [k, val] of Object.entries(r.value.values)) { stateChanges[k] = val; st.set(k, val); }
            if (r.value.version) (rs.rowVersions ??= {})[r.value.staticId] = r.value.version;
         }
         for (const it of page.items) {
            if (it.defaultValue !== null && (st.get(it.name) ?? null) === null) { stateChanges[it.name] = it.defaultValue; st.set(it.name, it.defaultValue); }
         }
         await syncItems(c, ctx);
         const comps = await runComputations(ev, [
            ...app.filter(x => x.point === 'before_header'),
            ...page.computations.filter(x => x.point === 'before_header'),
         ]);
         Object.assign(stateChanges, comps.changes);
         problems.push(...comps.errors);
         if (dbg && Object.keys(comps.changes).length) dbg.log('computation', `before_header mengubah: ${Object.keys(comps.changes).join(', ')}`);
         for (const e of comps.errors) dbg?.log('computation', `gagal: ${e}`);
      }

      // 4. regions, header buttons, navigation (everything filtered by authorization and conditions)
      regionsHtml = [];
      const shown = new Map<string, RegionDef>();
      for (const r of page.regions) {
         if (await ev.allows(r)) shown.set(r.staticId, r);
         else dbg?.log(`region ${r.staticId}`, 'tidak tampil (otorisasi atau kondisi)');
      }
      // facet values sent with this request apply before any region is drawn (the report and the counts read them)
      await applyFacets(v, shown);
      // regions shown as tabs live inside their selector, not on the grid
      const inTabs = new Set(page.regions.filter(r => r.selector && r.selector.mode === 'tabs').flatMap(r => r.selector!.regions));
      for (const r of page.regions) {
         if (!shown.has(r.staticId) || inTabs.has(r.staticId)) continue;
         const draw = () => r.type === 'region_selector' ? renderSelector(v, r, shown) : renderRegion(v, r);
         const h = dbg ? await dbg.time(`region ${r.staticId}`, `${r.type} ditampilkan`, draw) : await draw();
         if (h) regionsHtml.push({ region: r, html: h });
      }
      for (const b of page.buttons.filter(b => b.position === 'header')) {
         const h = await buttonHtml(v, b);
         if (h) headerButtons.push(h);
      }
      nav = await filterNav(v, ctx.app.nav);
      daJson = dynamicActionsFor(v);
      parentAllowed = page.breadcrumbParent !== null && (await canOpen(v, page.breadcrumbParent));
      await c.query('commit');
   } catch (e) {
      await c.query('rollback').catch(() => {});
      throw e;
   } finally {
      untrace?.();
      c.release();
   }
   await ev.flush();
   if (Object.keys(stateChanges).length) await saveState(ctx.pool, ctx.session, stateChanges);
   for (const p of problems) dbg?.log('page', `masalah: ${p}`);
   dbg?.log('page', `Selesai: ${regionsHtml.length} region tampil; session state diubah: ${Object.keys(stateChanges).filter(k => !k.startsWith('__')).join(', ') || '-'}`);

   const msgs: SafeHtml[] = [];
   if (flash) msgs.push(alert('success', flash));
   for (const p of problems) msgs.push(alert('danger', T('Terjadi masalah saat menyiapkan halaman.'), html`<p>${p}</p>`));
   if (rs.processError) msgs.push(alert('danger', rs.processError.title, html`<p>${rs.processError.detail}</p>`));
   if (rs.errors?.length) {
      msgs.push(alert('danger', T(rs.errors.length === 1 ? '%0 kesalahan perlu diperbaiki||1' : '%0 kesalahan perlu diperbaiki', rs.errors.length),
         html`<ul>${rs.errors.map(e => e.item ? html`<li><a href="#${e.item}">${e.message}</a></li>` : html`<li>${e.message}</li>`)}</ul>`,
         raw(' tabindex="-1" data-error-summary')));
   }

   const title = substitute(page.title ?? page.name, values(ctx), false);
   const formBody = html`<form method="post" action="${appBase(ctx.app)}/${page.no}${rs.dialog ? '?dialog=1' : ''}"${page.items.some(i => i.type === 'file') ? raw(' enctype="multipart/form-data"') : ''} novalidate>
         <input type="hidden" name="__csrf" value="${ctx.session.csrf}">
         <input type="hidden" name="__sid" value="${await issueSubmitToken(ctx.pool, ctx.session, page.no)}">
         <input type="hidden" name="__ps" value="${formState(ctx, page, rendered)}">
         ${layout(regionsHtml)}${daJson ? raw(`<script type="application/json" id="rpx-da">${daJson}</script>`) : ''}
      </form>${v.extraForms}`;
   if (rs.dialog) {
      return dialogDocument(`${title} · ${ctx.app.name}`, html`<div class="r-messages">${msgs}</div>`, formBody, ctx.app.lang).value;
   }
   const out = shell({
      app: ctx.app, page, nav, parentAllowed, username: ctx.session.appUserId ? ctx.session.username : null, csrf: ctx.session.csrf,
      logoutUrl: `${appBase(ctx.app)}/logout`, pageUrl: no => pageUrl(ctx, no), title,
      langs: langLinks(ctx.app, `${appBase(ctx.app)}/${page.no}`),
      headerActions: headerButtons.length ? html`<div class="r-page-head__actions">${headerButtons}</div>` : html``,
      messages: html`<div class="r-messages">${msgs}</div>`,
      body: formBody,
      toolbar: ctx.dev ? devToolbar({
         username: ctx.dev.username, pageNo: page.no, csrf: ctx.session.csrf, debugOn: ctx.session.debugLevel > 0,
         appHome: `/builder/apps/${encodeURIComponent(ctx.app.alias)}`,
         designer: `/builder/apps/${encodeURIComponent(ctx.app.alias)}/pages/${page.no}`,
         session: `${appBase(ctx.app)}/${page.no}/dev/session`,
         debugAction: `${appBase(ctx.app)}/${page.no}/dev/debug`,
         debugLog: `/builder/apps/${encodeURIComponent(ctx.app.alias)}/debug?page=${page.no}`,
      }) : undefined,
   });
   return out.value;
}

async function filterNav(v: View, entries: NavDef[]): Promise<NavDef[]> {
   const out: NavDef[] = [];
   for (const e of entries) {
      if (!(await v.ev.allows(e))) continue;
      if (e.target.page !== undefined && !(await canOpen(v, e.target.page))) continue;
      out.push({ ...e, children: await filterNav(v, e.children) });
   }
   return out;
}

function layout(rendered: { region: RegionDef; html: SafeHtml }[]): SafeHtml {
   const rows: { region: RegionDef; html: SafeHtml }[][] = [];
   for (const x of rendered) {
      if (x.region.newRow || !rows.length) rows.push([]);
      rows[rows.length - 1].push(x);
   }
   return html`${rows.map(row => html`<div class="r-row">${row.map(x => html`<div class="r-col-${x.region.colSpan}">${x.html}</div>`)}</div>`)}`;
}

/** Columns of a form region in a fixed order: what form_init reads and the row version hashes. */
function formColumns(region: RegionDef): ItemDef[] {
   return region.items.filter(i => i.column);
}

/**
 * What the form reads of a column. A file (bytea) is not read whole: its checksum and file name stand for it, so the
 * row version still notices a replaced file and the session keeps only the name.
 */
function readExpr(i: ItemDef): string {
   if (i.type !== 'file') return quoteIdent(i.column!);
   const col = quoteIdent(i.column!);
   const name = i.file?.nameColumn ? `${quoteIdent(i.file.nameColumn)}::text` : 'null';
   return `case when ${col} is null then null else md5(${col}) || ':' || coalesce(${name}, '') end`;
}
/** the value a file item keeps in the session: the stored file's name ("berkas" when the table keeps no name) */
const fileLabel = (v: string | null) => v === null ? null : (v.slice(33) || 'berkas');

async function readRow(c: pg.PoolClient, region: RegionDef, pkVals: (string | null)[], lock: boolean): Promise<(string | null)[] | null> {
   const cols = formColumns(region);
   const pks = cols.filter(i => i.pk);
   const sql = `select ${cols.map(readExpr).join(', ')} from ${quoteQualified(region.source!)}
                where ${pks.map((i, n) => `${quoteIdent(i.column!)} = $${n + 1}`).join(' and ')}${lock ? ' for update' : ''}`;
   const r = await c.query({ text: sql, values: pkVals, rowMode: 'array' });
   return r.rowCount ? (r.rows[0] as unknown[]).map(toText) : null;
}

// Lost-update detection: form_init signs a hash of the row it showed; form_dml re-reads the row
// FOR UPDATE and refuses to write when the hash differs (someone else changed it meanwhile).
function rowHash(vals: (string | null)[]): string {
   return createHash('sha256').update(JSON.stringify(vals)).digest('base64url').slice(0, 32);
}
function versionToken(ctx: Ctx, page: PageDef, region: RegionDef, vals: (string | null)[]): string {
   const h = rowHash(vals);
   return `${h}.${sign(ctx.secret, ctx.session.salt, `rv|${page.no}|${region.staticId}|${h}`)}`;
}
function versionMatches(ctx: Ctx, page: PageDef, region: RegionDef, token: string | undefined, current: (string | null)[]): boolean {
   const [h, sig] = (token ?? '').split('.');
   if (!h || !verify(ctx.secret, ctx.session.salt, `rv|${page.no}|${region.staticId}|${h}`, sig)) return false;
   return h === rowHash(current);
}

export class LostUpdateError extends Error {}

/**
 * GET .../:page/file/:item: the file stored for a file item, from the row the form shows (the key items in the session),
 * for users who may open the page and see the item. Read with the workspace role like every form read.
 */
export async function storedFile(ctx: Ctx, page: PageDef, itemName: string): Promise<{ data: Buffer; filename: string; mime: string }> {
   const it = page.items.find(i => i.name === itemName && i.type === 'file' && i.column);
   const region = it && page.regions.find(r => r.id === it.regionId && r.type === 'form' && r.source);
   if (!it || !region) throw new HttpError(404, T('Berkas tidak ditemukan'), T('Item ini tidak menyimpan berkas.'));
   const pks = formColumns(region).filter(i => i.pk);
   const pkVals = pks.map(i => ctx.session.state.get(i.name) ?? null);
   const c = await connectUserCode(ctx.pool, ctx.app.dbRole);
   const untrace = ctx.debug?.trace(c);
   const ev = new Evaluator(c, ctx);
   try {
      await c.query('begin');
      await enterUserCode(c, userCtx(ctx));
      const denial = await ev.pageDenial(page);
      if (denial) throw new HttpError(403, T('Akses ditolak'), denial.errorMsg);
      if (!(await ev.allows(region)) || !(await ev.allows(it))) throw new HttpError(403, T('Akses ditolak'), T('Anda tidak berhak membuka berkas ini.'));
      if (!pks.length || pkVals.some(x => x === null)) throw new HttpError(404, T('Berkas tidak ditemukan'), T('Belum ada data yang dibuka di formulir ini.'));
      const f = it.file!;
      const r = await c.query(
         `select ${quoteIdent(it.column!)}, ${f.nameColumn ? `${quoteIdent(f.nameColumn)}::text` : 'null'}, ${f.mimeColumn ? `${quoteIdent(f.mimeColumn)}::text` : 'null'}
            from ${quoteQualified(region.source!)} where ${pks.map((i, n) => `${quoteIdent(i.column!)} = $${n + 1}`).join(' and ')}`,
         pkVals);
      const row = r.rows[0] ? Object.values(r.rows[0]) as [Buffer | null, string | null, string | null] : null;
      if (!row?.[0]) throw new HttpError(404, T('Berkas tidak ditemukan'), T('Data ini belum menyimpan berkas.'));
      return { data: row[0], filename: row[1] || `${it.name.toLowerCase()}`, mime: row[2] || 'application/octet-stream' };
   } finally {
      await c.query('rollback').catch(() => {});
      untrace?.();
      c.release();
      await ev.flush();
   }
}

async function formInit(c: pg.PoolClient, ctx: Ctx, page: PageDef, p: ProcessDef):
      Promise<{ values: Record<string, string | null>; version: string | null; staticId: string }> {
   const region = page.regions.find(r => r.id === p.regionId)!;
   const cols = formColumns(region);
   const pkVals = cols.filter(i => i.pk).map(i => ctx.session.state.get(i.name) ?? null);
   const out: Record<string, string | null> = {};
   if (pkVals.some(x => x === null)) return { values: out, version: null, staticId: region.staticId };   // new record
   const row = await readRow(c, region, pkVals, false);
   if (!row) throw new Error(T('Data yang diminta tidak ditemukan (mungkin sudah dihapus).'));
   cols.forEach((it, n) => { out[it.name] = it.type === 'file' ? fileLabel(row[n]) : row[n]; });
   return { values: out, version: versionToken(ctx, page, region, row), staticId: region.staticId };
}

// ---------------------------------------------------------------------------
// Regions
// ---------------------------------------------------------------------------
/**
 * Region selector. Tabs: the chosen regions are rendered inside it, one panel each; rpx.js turns the links into a
 * tab list and shows one panel at a time (without JS every panel is shown, the links jump to them). Scroll: only
 * links to regions that stay in their own place on the page. Regions hidden by their condition or authorization
 * get no tab or link; with none left the selector is not shown.
 */
async function renderSelector(v: View, sel: RegionDef, shown: Map<string, RegionDef>): Promise<SafeHtml | null> {
   const s = sel.selector!;
   const members = s.regions.map(id => shown.get(id)).filter((r): r is RegionDef => !!r);
   if (!members.length) return null;
   const label = sel.title ?? T('Bagian halaman');
   if (s.mode === 'scroll') {
      return html`<nav class="r-jump" id="${sel.staticId}" aria-label="${label}" data-selector="scroll">
        <ul class="r-jump__list">${members.map(m => html`<li><a class="r-jump__link" href="#${m.staticId}">${m.title ?? m.staticId}</a></li>`)}</ul>
      </nav>`;
   }
   const panels: SafeHtml[] = [];
   for (const m of members) {
      panels.push(html`<div class="r-tabs__panel" id="${sel.staticId}-panel-${m.staticId}" data-tab-panel="${m.staticId}">${await renderRegion(v, m, true)}</div>`);
   }
   const titleId = `r-${sel.staticId}-title`;
   const plain = sel.template === 'plain';
   return html`<section class="r-region r-tabs${plain ? ' r-region--plain' : ''}" id="${sel.staticId}" data-selector="tabs"${s.remember ? raw(' data-remember') : ''}${sel.title && !plain ? html` aria-labelledby="${titleId}"` : ''}>
      ${sel.title && !plain ? html`<div class="r-region__header"><h2 class="r-region__title" id="${titleId}">${sel.title}</h2></div>` : ''}
      <nav class="r-tabs__list" aria-label="${label}" data-tablist>${members.map(m =>
         html`<a class="r-tabs__tab" href="#${m.staticId}" id="${sel.staticId}-tab-${m.staticId}" data-tab="${m.staticId}">${m.title ?? m.staticId}</a>`)}</nav>
      <div class="r-tabs__panels">${panels}</div>
   </section>`;
}

/** Dynamic content: the region's HTML is what its PL/pgSQL function body returns (escape data with rpx_rt.esc). */
async function dynamicContent(v: View, r: RegionDef): Promise<SafeHtml> {
   const c = v.ev.c;
   const res = await inSavepoint(c, () => runFunctionBody(c, v.ctx, r.source ?? "return '';", 'text'));
   if (!res.ok) return alert('danger', T('Isi region gagal dimuat.'), html`<p class="r-mono">${pgMessage(res.error)}</p>`);
   const out = res.value as string | null;
   if (out && out.trim()) return html`<div class="r-dynamic">${raw(out)}</div>`;
   return r.emptyText ? html`<p class="r-region__empty">${r.emptyText}</p>` : html``;
}

async function renderRegion(v: View, r: RegionDef, inTabs = false): Promise<SafeHtml> {
   const { ctx, rs } = v;
   let body: SafeHtml;
   let flush = false;
   if (r.type === 'classic_report') {
      body = await classicReport(v, r);
      flush = true;
   } else if (r.type === 'chart') {
      body = await renderChart(v, r);
   } else if (r.type === 'list' || r.type === 'content_row' || r.type === 'cards') {
      body = await renderCollection(v, r);
      flush = r.type !== 'cards';
   } else if (r.type === 'interactive_report') {
      body = await renderInteractiveReport(v, r);
      flush = true;
   } else if (r.type === 'interactive_grid') {
      body = await renderGrid(v, r);
      flush = true;
   } else if (r.type === 'faceted_search') {
      body = await renderFacets(v, r);
   } else if (r.type === 'dynamic_content') {
      const content = await dynamicContent(v, r);
      body = r.items.length ? html`${content}<div class="r-form">${await itemsHtml(v, r.items)}</div>` : content;
   } else if (r.type === 'form') {
      const rv = rs.rowVersions?.[r.staticId];
      body = html`${rv ? html`<input type="hidden" name="__rv_${r.staticId}" value="${rv}">` : ''}<div class="r-form">${await itemsHtml(v, r.items)}</div>`;
   } else {
      const content = r.source ? html`<div class="r-region__static">${raw(substitute(r.source, values(ctx), true))}</div>` : html``;
      body = r.items.length ? html`${content}<div class="r-form">${await itemsHtml(v, r.items)}</div>` : content;
   }
   const footer: SafeHtml[] = [];
   if (r.type !== 'classic_report' && r.type !== 'interactive_report') {
      for (const b of r.buttons.filter(b => b.position !== 'header')) {
         const h = await buttonHtml(v, b);
         if (h) footer.push(h);
      }
   }
   const titleId = `r-${r.staticId}-title`;
   // a tab's label is its title: the panel needs no second heading
   const plain = r.template === 'plain' || inTabs;
   return html`<section class="r-region${inTabs ? ' r-region--in-tabs' : plain ? ' r-region--plain' : ''}" id="${r.staticId}"${r.type === 'interactive_report' ? raw(' data-ir') : ''}${r.title && !plain ? html` aria-labelledby="${titleId}"` : ''}>
      ${r.title && !plain ? html`<div class="r-region__header"><h2 class="r-region__title" id="${titleId}">${r.title}</h2></div>` : ''}
      <div class="r-region__body${flush ? ' r-region__body--flush' : ''}">${body}</div>
      ${footer.length ? html`<div class="r-region__footer">${footer}</div>` : ''}
   </section>`;
}

async function classicReport(v: View, r: RegionDef): Promise<SafeHtml> {
   const { ctx, rs, page, ev } = v;
   const c = ev.c;
   const pageParam = `p_${r.staticId}`;
   const pageNo = Math.max(1, Number.parseInt(rs.query?.[pageParam] ?? '1', 10) || 1);
   const size = r.pageSize;
   const barButtons: SafeHtml[] = [];
   for (const b of r.buttons.filter(b => b.position !== 'header')) {
      const h = await buttonHtml(v, b);
      if (h) barButtons.push(h);
   }
   const barItems = await itemsHtml(v, r.items, true);
   // hidden items alone need no bar (a master-detail page keeps its selection in one)
   const searchBar = r.items.some(i => i.type !== 'hidden') || barButtons.length
      ? html`<div class="r-region__items"><div class="r-region__items-bar">${barItems}${barButtons}</div></div>`
      : barItems;

   const res = await inSavepoint(c, () => runSql(c, ctx, r.source ?? 'select 1', [size + 1, (pageNo - 1) * size],
      (sql, n) => `select * from (${sql}) rpx_q limit $${n} offset $${n + 1}`));
   if (!res.ok) {
      return html`${searchBar}<div class="r-region__body">${alert('danger', T('Laporan gagal dimuat.'), html`<p class="r-mono">${pgMessage(res.error)}</p>`)}</div>`;
   }
   const result = res.value;
   const fields = result.fields.map(f => f.name.toUpperCase());
   const rows = result.rows.slice(0, size).map(arr => {
      const o: Record<string, string | null> = {};
      fields.forEach((f, i) => { o[f] = toText(arr[i]); });
      return o;
   });
   const hasMore = result.rows.length > size;
   const cols = r.columns.length
      ? r.columns.filter(col => !col.hidden && fields.includes(col.name))
      : fields.map(f => ({ name: f, label: f, dataType: 'text', isPk: false, hidden: false, link: null, format: null as string | null }));
   // a link to a page the user may not open is shown as plain text
   const linkOk = new Map<string, boolean>();
   for (const col of cols) if (col.link) linkOk.set(col.name, await canOpen(v, col.link.page));

   if (!rows.length) {
      const filtered = pageNo > 1 || r.items.some(i => (ctx.session.state.get(i.name) ?? null) !== null);
      return html`${searchBar}<div class="r-empty">${icon('inbox')}
         <p class="r-empty__title">${filtered ? T('Tidak ada data yang cocok') : T('Belum ada data')}</p>
         <p>${r.emptyText ?? (filtered ? T('Ubah kata kunci pencarian untuk melihat data lain.') : T('Data akan tampil di sini setelah ditambahkan.'))}</p></div>`;
   }
   return html`${searchBar}
   <div class="r-table-wrap" tabindex="0" role="group" aria-label="${T('Tabel %0', r.title ?? r.staticId)}">
     <table class="r-table">
       <caption class="r-sr-only">${r.title ?? r.staticId}</caption>
       <thead><tr>${cols.map(col => html`<th scope="col"${col.dataType === 'number' ? raw(' class="r-num"') : ''}>${col.label}</th>`)}</tr></thead>
       <tbody>${rows.map(row => html`<tr>${cols.map(col => {
          const val = formatValue(row[col.name] ?? null, col.format);
          const cell = col.link && linkOk.get(col.name) ? html`<a class="r-cell-link" href="${targetUrl(ctx, col.link, row)}"${dialogAttrs(ctx, col.link)}>${val}</a>` : html`${val}`;
          return html`<td${col.dataType === 'number' ? raw(' class="r-num"') : ''}>${cell}</td>`;
       })}</tr>`)}</tbody>
     </table>
   </div>
   ${pagination(v, r, pageNo, rows.length, hasMore)}`;
}

/** "Baris 6–10" with previous / next links (nothing when everything fits on one page). */
export function pagination(v: View, r: RegionDef, pageNo: number, count: number, hasMore: boolean, noun = T('Baris')): SafeHtml {
   if (pageNo === 1 && !hasMore) return html``;
   const first = (pageNo - 1) * r.pageSize + 1;
   const last = first + count - 1;
   const nav = (n: number) => pageUrl(v.ctx, v.page.no, {}, '', { [`p_${r.staticId}`]: String(n) }) + `#${r.staticId}`;
   return html`<div class="r-pagination">
     <span>${hasMore ? T('%0 %1–%2', noun, first, last) : T('%0 %1–%2 dari %2', noun, first, last)}</span>
     <nav class="r-pagination__nav" aria-label="${T('Halaman %0', r.title ?? '')}">
       ${pageNo > 1 ? html`<a class="r-btn r-btn--sm r-btn--icon" href="${nav(pageNo - 1)}" aria-label="${T('Halaman sebelumnya')}">${icon('chevron-left')}</a>` : html`<span class="r-btn r-btn--sm r-btn--icon" aria-disabled="true">${icon('chevron-left')}</span>`}
       ${hasMore ? html`<a class="r-btn r-btn--sm r-btn--icon" href="${nav(pageNo + 1)}" aria-label="${T('Halaman berikutnya')}">${icon('chevron-right')}</a>` : html`<span class="r-btn r-btn--sm r-btn--icon" aria-disabled="true">${icon('chevron-right')}</span>`}
     </nav>
   </div>`;
}

/** Button markup, or null when its authorization/condition fails or it points to a page the user may not open. */
async function buttonHtml(v: View, b: ButtonDef): Promise<SafeHtml | null> {
   if (!(await v.ev.allows(b))) return null;
   const cls = `r-btn${b.hot ? ' r-btn--primary' : b.style === 'danger' ? ' r-btn--danger' : b.style === 'ghost' ? ' r-btn--ghost' : ''}`;
   const ic = b.style === 'danger' ? icon('trash-2') : b.position === 'header' && b.hot ? icon('plus') : html``;
   if (b.action === 'redirect' && b.target) {
      if (!(await canOpen(v, b.target.page))) return null;
      return html`<a class="${cls}" href="${targetUrl(v.ctx, b.target)}"${dialogAttrs(v.ctx, b.target)}>${ic}${b.label}</a>`;
   }
   if (b.action === 'close_dialog') {
      // in the dialog: closes it without saving; without JS / opened as a page: back to the calling page
      return v.rs.dialog
         ? html`<button type="button" class="${cls}" data-dialog-cancel>${ic}${b.label}</button>`
         : html`<a class="${cls}" href="${pageUrl(v.ctx, dialogReturnPage(v.ctx, v.page))}">${ic}${b.label}</a>`;
   }
   if (b.action === 'defined_by_da') {
      // does nothing by itself: its click dynamic action decides (and may submit with its own REQUEST)
      (v.daButtons ??= new Set()).add(b.name);
      return html`<button type="button" class="${cls}" data-button="${b.name}">${ic}${b.label}</button>`;
   }
   v.rendered.buttons.add(b.name);
   return html`<button type="submit" class="${cls}" name="REQUEST" value="${b.name}" data-button="${b.name}"${b.confirm ? html` data-confirm="${b.confirm}"` : ''}>${ic}${b.label}</button>`;
}

/**
 * The page's dynamic actions as JSON for the browser (rpx.js), and the REQUEST values their submit_page actions may
 * post. A click action is sent only when its button was rendered, so a button hidden by its condition or authorization
 * cannot be pressed through its dynamic action either. Hiding or disabling in the browser is convenience, not
 * security: read_only, conditions and authorization on the server are what protect data.
 */
function dynamicActionsFor(v: View): string {
   const list = v.page.dynamicActions.filter(d => d.event !== 'click' || v.daButtons?.has(d.button!));
   v.rendered.das = new Set(list.map(d => d.name));
   for (const d of list) {
      for (const a of [...d.actions, ...d.else]) if (a.action === 'submit_page' && a.request) v.rendered.buttons.add(a.request);
   }
   // server code stays on the server: the browser only learns that there is something to call
   const strip = (a: DaActionDef): DaActionDef => { const { code: _code, ...rest } = a; return rest; };
   const out = list.map(d => ({ ...d, actions: d.actions.map(strip), else: d.else.map(strip) }));
   // inside <script>: no "<" may end the element early
   return out.length ? JSON.stringify(out).replace(/</g, '\\u003c') : '';
}

// ---------------------------------------------------------------------------
// DYNAMIC ACTION CALL (POST …/:page/da): items to submit, then execute_server_code
// ---------------------------------------------------------------------------
export type DaCallResult =
   | { status: 200; body: { items: Record<string, string | null>; shown: Record<string, string> } }
   | { status: 400 | 422; body: { error: string; item?: string | null } };

/**
 * One call from rpx.js for an execute_server_code action, or for a refresh with items to submit.
 * The browser names the dynamic action and the position of the action in it; the code itself comes from the
 * page definition, never from the request. Only dynamic actions this form was rendered with (signed in __ps)
 * can be called, and only rendered, browser-editable items are taken from the request.
 */
export async function callDynamicAction(ctx: Ctx, page: PageDef, body: Record<string, unknown>): Promise<DaCallResult> {
   const str = (k: string) => (typeof body[k] === 'string' ? body[k] as string : '');
   const rendered = readFormState(ctx, page, body as Record<string, string>);
   const da = page.dynamicActions.find(d => d.name === str('da'));
   const action: DaActionDef | undefined = da ? [...da.actions, ...da.else][Number(str('a'))] : undefined;
   if (!da || !rendered.das?.has(da.name) || !action
       || !(action.action === 'execute_server_code' || (action.action === 'refresh' && action.items_to_submit?.length))) {
      return { status: 400, body: { error: T('Aksi ini tidak tersedia di halaman. Muat ulang halaman lalu coba lagi.') } };
   }

   // 1. items to submit -> session state, checked like a page submit
   const posted: Record<string, string | null> = {};
   for (const name of action.items_to_submit ?? []) {
      const it = page.items.find(i => i.name === name);
      if (!it || !rendered.items.has(name) || it.type === 'display_only' || it.protection === 'restricted' || isProtectedHidden(it)) continue;
      posted[name] = postedValue(it, body[name]);
   }
   const stateBefore = new Map(ctx.session.state);
   // the submitted values are in place for the checks (cascading lists) and the code; restored if anything fails
   for (const [k, v] of Object.entries(posted)) ctx.session.state.set(k, v);
   const c = await connectUserCode(ctx.pool, ctx.app.dbRole);
   const untrace = ctx.debug?.trace(c);
   const ev = new Evaluator(c, ctx, da.button ?? '');
   let result: DaCallResult | null = null;
   let changes: Record<string, string | null> = {};
   const shown: Record<string, string> = {};
   try {
      await c.query('begin');
      await enterUserCode(c, userCtx(ctx));
      const denial = await ev.pageDenial(page);
      if (denial) throw new HttpError(403, T('Akses ditolak'), denial.errorMsg);
      const btn = da.button ? page.buttons.find(b => b.name === da.button) : undefined;
      if (btn && !(await ev.authorized(btn.authzId))) throw new HttpError(403, T('Akses ditolak'), T('Anda tidak berhak menjalankan aksi ini.'));
      for (const [name, v] of Object.entries(posted)) {
         const problem = await checkValue(c, ctx, page.items.find(i => i.name === name)!, v);
         if (problem) { result = { status: 422, body: { error: problem.message, item: problem.item } }; break; }
      }
      if (!result) {
         if (action.action === 'execute_server_code') {
            // 2. the block, as the workspace role, with the submitted values bound; its changes are committed
            const before = await readUserCodeItems(c);
            const run = await inSavepoint(c, () => c.query(wrapDoBlock(translateBinds(action.code!, 'plpgsql').text)));
            if (run.ok) {
               const after = await readUserCodeItems(c);
               for (const [k, x] of Object.entries(after)) if (before[k] !== x && ctx.app.itemsByName.has(k)) changes[k] = x;
            } else {
               const m = await userMessage(c, ctx, run.error, { page: page.no, component: `dynamic action ${da.name}`, request: da.button ?? undefined });
               result = { status: 422, body: { error: m.text } };
            }
         }
      }
      if (result) {
         await c.query('rollback');
      } else {
         for (const [k, v] of Object.entries(changes)) ctx.session.state.set(k, v);
         for (const name of action.items_to_return ?? []) {
            const it = page.items.find(i => i.name === name);
            if (it && (it.type === 'display_only' || rendered.items.has(name))) {
               shown[name] = await shownText(c, ctx, it, ctx.session.state.get(name) ?? null);
            }
         }
         await c.query('commit');
      }
   } catch (e) {
      await c.query('rollback').catch(() => {});
      ctx.session.state.clear();
      for (const [k, v] of stateBefore) ctx.session.state.set(k, v);
      throw e;
   } finally {
      untrace?.();
      c.release();
   }
   await ev.flush();
   if (result) {
      // nothing was saved: the session keeps its values from before the call
      ctx.session.state.clear();
      for (const [k, v] of stateBefore) ctx.session.state.set(k, v);
      return result;
   }
   await saveState(ctx.pool, ctx.session, { ...posted, ...changes });
   const items: Record<string, string | null> = {};
   for (const name of action.items_to_return ?? []) items[name] = ctx.session.state.get(name) ?? null;
   return { status: 200, body: { items, shown } };
}

// ---------------------------------------------------------------------------
// ACCEPT (POST)
// ---------------------------------------------------------------------------
export type AcceptResult = { redirect: string } | { html: string; status: number } | { closeDialog: true };

export async function acceptPage(ctx: Ctx, page: PageDef, body: Record<string, string>, dialog = false): Promise<AcceptResult> {
   const request = typeof body.REQUEST === 'string' ? body.REQUEST : '';
   const dbg = ctx.debug;
   dbg?.log('page', `Halaman ${page.no} "${page.name}" dikirim, REQUEST = ${request || '(kosong)'}`);

   // 1. the signed form state: which items/buttons were rendered + protected hidden values unchanged
   const rendered = readFormState(ctx, page, body);
   if (request && !rendered.buttons.has(request)) {
      throw new HttpError(400, T('Permintaan tidak valid'), T('Tombol yang dikirim tidak tersedia di halaman ini.'));
   }

   // 2. each rendered form is processed once (double click without JS, browser resend, replay)
   if (!(await consumeSubmitToken(ctx.pool, ctx.session, page.no, body.__sid))) {
      throw new HttpError(409, T('Formulir sudah dikirim'),
         T('Formulir ini sudah dikirim sebelumnya, jadi tidak diproses lagi. Buka halaman kembali untuk mengirim perubahan baru.'));
   }

   // 3. posted values -> session state: only items that were rendered; restricted & display-only are ignored
   const posted: Record<string, string | null> = {};
   const fileErrors: { item: string; message: string }[] = [];
   const fileBefore: Record<string, string | null> = {};
   for (const it of page.items) {
      if (!rendered.items.has(it.name) || it.type === 'display_only' || it.protection === 'restricted') continue;
      if (it.type === 'file') {
         // no file chosen: the stored one stays. A chosen file must fit the item's size and type; its name is the item value
         const up = ctx.uploads?.get(it.name);
         if (!up) {
            // the remove box: the stored file goes (columns emptied by form_dml); not for a required item
            if (body[`${REMOVE_FILE}${it.name}`] === 'Y' && !it.required && ctx.session.state.get(it.name) != null) {
               fileBefore[it.name] = ctx.session.state.get(it.name) ?? null;
               posted[it.name] = null;
               (ctx.fileRemovals ??= new Set()).add(it.name);
               dbg?.log('submit', `Berkas ${it.name} dihapus`);
            }
            continue;
         }
         const problem = uploadProblem(it, up);
         if (problem) { fileErrors.push({ item: it.name, message: problem }); ctx.uploads!.delete(it.name); continue; }
         fileBefore[it.name] = ctx.session.state.get(it.name) ?? null;
         posted[it.name] = up.filename;
         continue;
      }
      // unticked boxes and unchosen radio groups are not sent at all: for those, absent means empty / off
      if (!(it.name in body) && !absentMeansEmpty(it)) continue;
      posted[it.name] = postedValue(it, (body as Record<string, unknown>)[it.name]);
   }
   await saveState(ctx.pool, ctx.session, posted);
   dbg?.log('submit', `Nilai diterima ke session state: ${Object.keys(posted).join(', ') || '-'}`);
   for (const [n, u] of ctx.uploads ?? []) dbg?.log('submit', `Berkas ${n}: ${u.filename} (${u.mimetype}, ${u.data.length} byte)`);

   // 4. authorization re-check, after-submit computations, validations (read-only transaction)
   const errors: { item: string | null; message: string }[] = [...fileErrors];
   {
      const c = await connectUserCode(ctx.pool, ctx.app.dbRole);
      const untrace = ctx.debug?.trace(c);
      const ev = new Evaluator(c, ctx, request);
      try {
         await c.query('begin');
         await enterUserCode(c, userCtx(ctx));
         const denial = await ev.pageDenial(page);
         if (denial) throw new HttpError(403, T('Akses ditolak'), denial.errorMsg);
         const btn = page.buttons.find(b => b.name === request);
         if (btn && !(await ev.authorized(btn.authzId))) throw new HttpError(403, T('Akses ditolak'), T('Anda tidak berhak menjalankan aksi ini.'));
         const comps = await runComputations(ev, page.computations.filter(x => x.point === 'after_submit'));
         if (Object.keys(comps.changes).length) await saveState(ctx.pool, ctx.session, comps.changes);
         for (const m of comps.errors) errors.push({ item: null, message: m });
         errors.push(...await validate(ev, page, request, rendered));
         await c.query('rollback');      // validations never change data
      } catch (e) {
         await c.query('rollback').catch(() => {});
         throw e;
      } finally {
         untrace?.();
         c.release();
      }
      await ev.flush();
   }
   for (const e of errors) dbg?.log(e.item ? `validation ${e.item}` : 'validation', `gagal: ${e.message}`);
   if (errors.length) {
      // a chosen file is not kept across a failed submit (the browser cannot refill a file box): back to what is stored
      if (Object.keys(fileBefore).length) await saveState(ctx.pool, ctx.session, fileBefore);
      return { status: 422, html: await renderPage(ctx, page, { runBeforeHeader: false, errors, rowVersions: postedVersions(page, body), dialog }) };
   }

   // 5. processes and branch choice (one transaction, developer code as the workspace role)
   const messages: string[] = [];
   let changes: Record<string, string | null> = {};
   const before = new Map(ctx.session.state);
   const c = await connectUserCode(ctx.pool, ctx.app.dbRole);
   const untrace = ctx.debug?.trace(c);
   const ev = new Evaluator(c, ctx, request);
   let failed: { title: string; detail: string } | null = null;
   let processFailure: { error: unknown; process: ProcessDef } | null = null;
   let target: Target = { page: page.no };
   let closeDialog = false;
   try {
      await c.query('begin');
      await enterUserCode(c, userCtx(ctx));
      for (const p of page.processes.filter(p => p.point === 'after_submit' && !isGridRowProcess(page, p))) {
         if (p.whenButton && p.whenButton !== request) { dbg?.log(`process ${p.name}`, `dilewati: hanya untuk tombol ${p.whenButton}`); continue; }
         if (!(await ev.holds(p.condition))) { dbg?.log(`process ${p.name}`, 'dilewati: kondisi tidak terpenuhi'); continue; }
         if (p.type === 'close_dialog') { closeDialog = true; dbg?.log(`process ${p.name}`, 'close_dialog'); continue; }
         try {
            const run = () => runProcess(c, ctx, page, p, request, body);
            const ch = dbg ? await dbg.time(`process ${p.name}`, `${p.type} dijalankan`, run) : await run();
            if (dbg && Object.keys(ch).length) dbg.log(`process ${p.name}`, `mengubah: ${Object.keys(ch).join(', ')}`);
            changes = { ...changes, ...ch };
            for (const [k, val] of Object.entries(ch)) ctx.session.state.set(k, val);
            if (p.successMsg) messages.push(p.successMsg);
         } catch (e) {
            failed = e instanceof LostUpdateError
               ? { title: T('Data diubah pengguna lain'), detail: e.message }
               : { title: p.errorMsg ?? T('Proses "%0" gagal.', p.name), detail: pgMessage(e) };
            if (!(e instanceof LostUpdateError)) processFailure = { error: e, process: p };
            dbg?.log(`process ${p.name}`, `gagal, semua perubahan dibatalkan: ${failed.detail}`);
            break;
         }
      }
      if (!failed && !(closeDialog && dialog)) {
         if (closeDialog) target = { page: dialogReturnPage(ctx, page) };
         for (const b of page.branches) {
            if ((b.whenButton && b.whenButton !== request) || !(await ev.holds(b.condition))) continue;
            target = b.target;
            dbg?.log('branch', `branch ke-${page.branches.indexOf(b) + 1} dipilih`);
            break;
         }
         dbg?.log('branch', `Tujuan: ${closeDialog && dialog ? 'tutup dialog' : targetUrl(ctx, target)}`);
      }
      if (failed) {
         await c.query('rollback');
         if (processFailure) {
            // error handling of the application (runs after the rollback, in a transaction of its own that keeps nothing)
            const pf: { error: unknown; process: ProcessDef } = processFailure;
            await c.query('begin');
            await enterUserCode(c, userCtx(ctx));
            const m = await userMessage(c, ctx, pf.error, { page: page.no, component: `process ${pf.process.name}`, request });
            await c.query('rollback');
            if (m.by !== 'database' && m.by !== 'other') failed = { title: pf.process.errorMsg ?? T('Data belum tersimpan.'), detail: m.text };
         }
      } else await c.query('commit');
   } catch (e) {
      await c.query('rollback').catch(() => {});
      throw e;
   } finally {
      untrace?.();
      c.release();
   }
   await ev.flush();
   if (failed) {
      // the failed transaction changed nothing, so neither does session state
      ctx.session.state.clear();
      for (const [k, val] of before) ctx.session.state.set(k, val);
      return { status: 422, html: await renderPage(ctx, page, { runBeforeHeader: false, processError: failed, rowVersions: postedVersions(page, body), dialog }) };
   }
   await saveState(ctx.pool, ctx.session, changes);
   if (messages.length) {
      const vals = values(ctx);
      await saveState(ctx.pool, ctx.session, { [FLASH_KEY]: messages.map(m => substitute(m, vals, false)).join(' ') });
   }
   if (closeDialog && dialog) return { closeDialog: true };
   return { redirect: targetUrl(ctx, target) };
}

async function validate(ev: Evaluator, page: PageDef, request: string, rendered: Rendered): Promise<{ item: string | null; message: string }[]> {
   const { ctx, c } = ev;
   const errors: { item: string | null; message: string }[] = [];
   const val = (n: string) => ctx.session.state.get(n) ?? null;
   // required / max length only for items the user was shown, and not when deleting
   if (!isDelete(request)) {
      for (const it of page.items) {
         if (!rendered.items.has(it.name)) continue;
         const x = val(it.name);
         if (it.required && it.type !== 'hidden' && it.type !== 'display_only' && x === null) {
            errors.push({ item: it.name, message: T('%0 wajib diisi.', it.label ?? it.name) });
         } else if (it.maxLength !== null && x !== null && [...x].length > it.maxLength) {
            // the browser's maxlength is only a hint (and counts UTF-16 units); the server counts characters
            errors.push({ item: it.name, message: T('%0 maksimal %1 karakter.', it.label ?? it.name, it.maxLength) });
         } else if (it.selectionOf) {
            const region = page.regions.find(r => r.staticId === it.selectionOf);
            const problem = region ? await selectionProblem(c, ctx, region, x) : null;
            if (problem) errors.push({ item: null, message: problem });
         } else if (it.type !== 'hidden' && it.type !== 'display_only') {
            // type of the value, and list items only accept values from their list
            const problem = await checkValue(c, ctx, it, x);
            if (problem) errors.push(problem);
         }
      }
   }
   for (const rule of page.validations) {
      if (rule.region) continue;              // grid validations run when the grid is saved, once per row
      if (rule.whenButton && rule.whenButton !== request) continue;
      if (rule.item && (!rendered.items.has(rule.item) || errors.some(e => e.item === rule.item))) continue;
      if (!(await ev.holds(rule.condition))) continue;
      const message = await checkRule(ev, rule, rule.item);
      if (message !== null) errors.push({ item: rule.item, message });
   }
   return errors;
}

/**
 * One validation rule, with the values of the evaluator's session (for a grid row: the row's columns laid over it).
 * `target` = the item or grid column the value rules (not_null, regex, is_*) check. Returns the error text, or null.
 */
export async function checkRule(ev: Evaluator, rule: ValidationDef, target: string | null): Promise<string | null> {
   const { ctx, c } = ev;
   const val = (n: string) => ctx.session.state.get(n) ?? null;
   if (rule.type === 'not_null') return target && val(target) === null ? rule.errorMsg : null;
   if (rule.type === 'regex') {
      const x = target ? val(target) : null;
      return x !== null && !new RegExp(rule.expression!).test(x) ? rule.errorMsg : null;
   }
   if (rule.type === 'is_numeric' || rule.type === 'is_date' || rule.type === 'is_timestamp') {
      const x = target ? val(target) : null;
      return x !== null && typeChecks[rule.type](x, target!) ? rule.errorMsg : null;
   }
   if (rule.type === 'fn_boolean' || rule.type === 'fn_returns_error') {
      // PL/pgSQL function body: boolean (true = valid), or the error text (null = valid)
      const r = await inSavepoint(c, () => runFunctionBody(c, ctx, rule.expression!, rule.type === 'fn_boolean' ? 'boolean' : 'text'));
      if (!r.ok) return `${rule.errorMsg} (${pgMessage(r.error)})`;
      if (rule.type === 'fn_boolean') return r.value === true ? null : rule.errorMsg;
      return r.value !== null && r.value !== '' ? substitute(String(r.value), values(ctx), false) : null;
   }
   // sql rules: an expression over an empty item is skipped ("required" covers emptiness)
   if (target && val(target) === null) return null;
   const wrap = rule.type === 'sql_expression' ? (s: string) => `select coalesce((${s})::boolean, false)`
      : rule.type === 'sql_exists' ? (s: string) => `select exists (${s})` : (s: string) => `select not exists (${s})`;
   const r = await inSavepoint(c, () => runSql(c, ctx, rule.expression!, [], wrap));
   if (!r.ok) return `${rule.errorMsg} (${pgMessage(r.error)})`;
   return r.value.rows[0][0] === true ? null : rule.errorMsg;
}

function postedVersions(page: PageDef, body: Record<string, string>): Record<string, string> {
   const out: Record<string, string> = {};
   for (const r of page.regions) {
      const x = body[`__rv_${r.staticId}`];
      if (typeof x === 'string' && /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(x)) out[r.staticId] = x;
   }
   return out;
}

const isDelete = (request: string) => /^(DELETE|HAPUS)$/.test(request);

async function runProcess(c: pg.PoolClient, ctx: Ctx, page: PageDef, p: ProcessDef, request: string,
                          body: Record<string, string>): Promise<Record<string, string | null>> {
   const state = (n: string) => ctx.session.state.get(n) ?? null;
   if (p.type === 'clear_cache') {
      await clearPages(ctx.pool, ctx.session, ctx.app, [page.no]);
      return {};
   }
   if (p.type === 'plpgsql') {
      // refresh rpx_rt items with what earlier processes changed, then run the block
      await leaveUserCode(c);
      await enterUserCode(c, userCtx(ctx, bindValues(ctx.app, ctx.session)));
      const before = await readUserCodeItems(c);
      await c.query(wrapDoBlock(translateBinds(p.code!, 'plpgsql').text));
      const after = await readUserCodeItems(c);
      const out: Record<string, string | null> = {};
      for (const [k, x] of Object.entries(after)) {
         if (before[k] !== x && ctx.app.itemsByName.has(k)) out[k] = x;
      }
      return out;
   }
   if (p.type !== 'form_dml') return {};

   const region = page.regions.find(r => r.id === p.regionId)!;
   const table = quoteQualified(region.source!);
   const cols = region.items.filter(i => i.column && i.type !== 'display_only' && i.type !== 'file');
   const pks = cols.filter(i => i.pk);
   const pkVals = pks.map(i => state(i.name));
   // column = value pairs written besides the key: the items, plus each newly uploaded file (data, name, type)
   const assign: { column: string; value: unknown }[] = cols.filter(i => !i.pk).map(i => ({ column: i.column!, value: state(i.name) }));
   for (const it of region.items) {
      if (it.type === 'file' && it.column && ctx.fileRemovals?.has(it.name) && !ctx.uploads?.get(it.name)) {
         assign.push({ column: it.column, value: null });
         if (it.file?.nameColumn) assign.push({ column: it.file.nameColumn, value: null });
         if (it.file?.mimeColumn) assign.push({ column: it.file.mimeColumn, value: null });
         continue;
      }
      const up = it.type === 'file' && it.column ? ctx.uploads?.get(it.name) : undefined;
      if (!up) continue;
      assign.push({ column: it.column!, value: up.data });
      if (it.file?.nameColumn) assign.push({ column: it.file.nameColumn, value: up.filename });
      if (it.file?.mimeColumn) assign.push({ column: it.file.mimeColumn, value: up.mimetype });
   }
   const where = pks.map((i, n) => `${quoteIdent(i.column!)} = $${n + 1}`).join(' and ');

   if (pkVals.every(x => x !== null)) {
      // update / delete of an existing row: lock it and compare with the version the user saw
      const current = await readRow(c, region, pkVals, true);
      if (!current) throw new Error(T('Data sudah tidak ada (mungkin dihapus pengguna lain).'));
      if (!versionMatches(ctx, page, region, body[`__rv_${region.staticId}`], current)) {
         throw new LostUpdateError(T('Data ini diubah pengguna lain sejak Anda membukanya, jadi perubahan Anda tidak disimpan. Buka ulang data dari daftar untuk melihat versi terbaru, lalu ulangi perubahan Anda.'));
      }
   }

   if (isDelete(request)) {
      if (pkVals.some(x => x === null)) throw new Error(T('Tidak ada data yang dipilih untuk dihapus.'));
      const r = await c.query(`delete from ${table} where ${where}`, pkVals);
      if (!r.rowCount) throw new Error(T('Data sudah tidak ada (mungkin dihapus pengguna lain).'));
      return {};
   }
   if (pkVals.some(x => x === null)) {
      // insert: omit null columns so column defaults / identity apply
      const withVal = [...pks.filter(i => state(i.name) !== null).map(i => ({ column: i.column!, value: state(i.name) as unknown })),
                       ...assign.filter(a => a.value !== null)];
      const sql = withVal.length
         ? `insert into ${table} (${withVal.map(a => quoteIdent(a.column)).join(', ')}) values (${withVal.map((_, n) => `$${n + 1}`).join(', ')})`
         : `insert into ${table} default values`;
      const r = await c.query({ text: `${sql} returning ${pks.map(i => quoteIdent(i.column!)).join(', ')}`, values: withVal.map(a => a.value), rowMode: 'array' });
      const out: Record<string, string | null> = {};
      pks.forEach((i, n) => { out[i.name] = toText(r.rows[0][n]); });
      return out;
   }
   if (!assign.length) return {};
   const sets = assign.map((a, n) => `${quoteIdent(a.column)} = $${pks.length + n + 1}`).join(', ');
   const r = await c.query(`update ${table} set ${sets} where ${where}`, [...pkVals, ...assign.map(a => a.value)]);
   if (!r.rowCount) throw new Error(T('Data sudah tidak ada (mungkin dihapus pengguna lain).'));
   return {};
}
