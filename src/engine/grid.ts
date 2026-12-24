import type pg from 'pg';
import { createHash } from 'node:crypto';
import { connectUserCode, quoteIdent, quoteQualified, toText, enterUserCode } from './db.ts';
import { html, raw, type SafeHtml } from './html.ts';
import { aggregateQuery, AGGS, aggValue, applyParams, buildQuery, conditionText, describe, downloadUrl, filterPanel, formatValue, grouping,
   irState, okMessageKey, P, stateKey, type Col, type IrState } from './ir.ts';
import { columnPanel, listReports, reportPanel, reportRights, type SavedReport } from './saved-report.ts';
import { checkValue, lovOptions, numberFromId } from './items.ts';
import type { GridOp, ItemDef, PageDef, ProcessDef, RegionDef } from './model.ts';
import { translateBinds, wrapDoBlock } from './bind.ts';
import { sign, verify } from './checksum.ts';
import { alert, icon } from './templates.ts';
import { userMessage } from './errors.ts';
import { inSavepoint, pgMessage, syncItems, userCtx, type Ctx } from './usercode.ts';
import { Evaluator } from './guard.ts';
import { canOpen, checkRule, dialogAttrs, HttpError, pageUrl, targetUrl, type View } from './runtime.ts';
import { T } from './ui-text.ts';

// Interactive grid: the rows of one table, edited in place.
//
// The server renders a plain table (without JavaScript it is a read-only report with search, sort and paging);
// rpx.js turns it into an editable grid. Changes are sent together to POST …/:page/region/:sid/grid and saved in one
// transaction as the workspace role (padanan "Interactive Grid - Automatic Row Processing (DML)"):
// - each operation (insert, update, delete) may be switched off or put behind an authorization scheme; the browser
//   is only offered what the user may do, and a request with anything else is refused whole (403);
// - every value is checked like a page item (type, list, required, length);
// - every changed or deleted row must carry the signed version token it was shown with (so only rows this session saw
//   can be changed, and a row someone else changed meanwhile is refused instead of overwritten);
// - the page's validations for the grid run once per new or changed row, with the row's columns as binds;
// - nothing is saved unless every row is fine.
//
// The toolbar offers what an interactive report does, minus what does not fit an editable table (Paket C): Filter,
// Kolom (the key and required columns always stay), Total (aggregates over every row the search and filters keep, on the
// last page), Laporan (saved reports, same table and rights as a report: saved_reports), and CSV/Excel downloads. Columns
// with a list of values are left out of Filter and Total: their cells show names but hold codes. The state lives in the
// same session key as a report's; control breaks, highlights and summaries are not offered and are ignored.

export const GRID_TYPES = new Set(['text', 'textarea', 'number', 'date', 'datetime', 'select', 'switch', 'display_only']);

export interface GridCol extends Col {
   /** how the cell is edited; null = not edited (primary key, hidden, display only) */
   editType: string | null;
   item: ItemDef | null;
}

/** Right aligned: numbers, but not a list of values whose cells show names (e.g. Departemen). */
const isNum = (col: GridCol): boolean => col.kind === 'number' && col.editType !== 'select';

/** The grid's own query: the declared columns of its table, in order. */
function gridSql(r: RegionDef): string {
   return `select ${r.columns.map(c => quoteIdent(c.name.toLowerCase())).join(', ')} from ${quoteQualified(r.source!)}`;
}
const asReport = (r: RegionDef): RegionDef => ({ ...r, source: gridSql(r), sourceType: 'sql' });

const DEFAULT_EDIT: Record<string, string> = { number: 'number', date: 'date', timestamp: 'datetime', boolean: 'switch', text: 'text' };

/** A page-item lookalike for a cell, so the item checks (type, list membership) apply unchanged. */
function cellItem(r: RegionDef, col: Col, type: string): ItemDef {
   const e = col.edit!;
   return {
      id: '', name: col.name, type: type === 'textarea' ? 'textarea' : type, label: col.label, regionId: r.id, colSpan: 12,
      required: e.required, protection: 'none', column: col.name.toLowerCase(), pk: false, defaultValue: null,
      lov: e.lov, nullDisplay: e.nullDisplay, cascade: [], onValue: 'Y', offValue: 'N', inline: false, format: col.format,
      readOnly: null, help: null, placeholder: null, maxLength: e.maxLength, authzId: null, condition: null, file: null,
   };
}

export async function gridColumns(c: pg.PoolClient, ctx: Ctx, r: RegionDef): Promise<GridCol[]> {
   const cols = await describe(c, ctx, asReport(r));
   return cols.map(col => {
      // the detail grid's link column is filled from the selected master row, never typed; a column that links to
      // another page is shown as a link, not edited
      const t = col.isPk || col.hidden || !col.edit || col.link || col.name === r.master?.column ? null : (col.edit.type ?? DEFAULT_EDIT[col.kind] ?? 'text');
      const editType = t === 'display_only' ? null : t;
      return { ...col, editType, item: editType ? cellItem(r, col, editType) : null };
   });
}

// --- row versions: a hash of the row as shown, signed with its primary key -------------------------------------
const rowHash = (vals: (string | null)[]) => createHash('sha256').update(JSON.stringify(vals)).digest('base64url').slice(0, 32);
const versionMsg = (page: number, r: RegionDef, pk: string, h: string) => `grid|${page}|${r.staticId}|${pk}|${h}`;
function rowToken(ctx: Ctx, page: number, r: RegionDef, pk: string, vals: (string | null)[]): string {
   const h = rowHash(vals);
   return `${h}.${sign(ctx.secret, ctx.session.salt, versionMsg(page, r, pk, h))}`;
}
/** 'forged' = not a token this session was given for that row; 'changed' = the row differs from what was shown */
function checkToken(ctx: Ctx, page: number, r: RegionDef, pk: string, token: unknown, current: (string | null)[]): 'ok' | 'forged' | 'changed' {
   const [h, sig] = (typeof token === 'string' ? token : '').split('.');
   if (!h || !verify(ctx.secret, ctx.session.salt, versionMsg(page, r, pk, h), sig)) return 'forged';
   return h === rowHash(current) ? 'ok' : 'changed';
}
const pkKey = (cols: GridCol[], vals: Record<string, string | null>) => JSON.stringify(cols.filter(c => c.isPk).map(c => vals[c.name] ?? null));

// --- render -----------------------------------------------------------------------------------------------------
const toLocalInput = (v: string) => v.replace(' ', 'T').slice(0, 16);
/** value as the editor holds it: Y/N for switches, YYYY-MM-DDTHH:MM for date-times, the stored text otherwise */
function editValue(col: GridCol, v: string | null): string {
   if (v === null) return '';
   if (col.editType === 'datetime') return toLocalInput(v);
   if (col.editType === 'date') return v.slice(0, 10);
   return v;
}
function shownValue(col: GridCol, v: string | null, options: Map<string, Map<string, string>>): string {
   if (v === null || v === '') return '';
   if (col.editType === 'select') return options.get(col.name)?.get(v) ?? v;
   if (col.editType === 'switch' || col.kind === 'boolean') return v === 'Y' ? T('Ya') : T('Tidak');
   if (col.editType === 'date' || col.kind === 'date') return formatValue(v, 'date');
   if (col.editType === 'datetime' || col.kind === 'timestamp') return formatValue(v, 'datetime');
   return formatValue(v, col.format);
}

/** JSON inside <script type="application/json">: nothing may close the element early. */
const jsonForHtml = (o: unknown) => JSON.stringify(o).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');

export function gridSaveUrl(ctx: Ctx, pageNo: number, r: RegionDef): string {
   return `${pageUrl(ctx, pageNo)}/region/${encodeURIComponent(r.staticId)}/grid`;
}

// --- loading: the rows a grid shows (shared by a master grid and its details, once per page view) -------------
interface Loaded {
   cols: GridCol[]; st: IrState; rows: (string | null)[][]; hasMore: boolean; master: Selection | null;
   /** the aggregates over every row kept by search, filters and the master row (last page only), and what went wrong */
   totals: (string | null)[] | null; problem: string | null; done: string | null; reports: SavedReport[];
}
/** a grid's key and required columns: always shown (and so always sent with a new row) */
const fixedCol = (col: GridCol) => col.isPk || !!(col.editType && col.edit?.required);
/** the columns shown: those not hidden by the spec, less those the user switched off in Kolom */
export function gridShown(cols: GridCol[], st: IrState): GridCol[] {
   const visible = cols.filter(c => !c.hidden);
   if (!st.cols) return visible;
   const chosen = new Set(st.cols);
   return visible.filter(c => fixedCol(c) || chosen.has(c.name));
}
/** what Filter and Total offer: shown columns, except a list of values (the cell shows a name, the column holds a code) */
const filterableCols = (cols: GridCol[]) => cols.filter(c => c.editType !== 'select');
/** a detail grid's master: its region, the selected row's key (null = nothing to select) and a label for that row */
interface Selection { region: RegionDef; pk: string | null; label: string | null }
type Load = { ok: true; value: Loaded } | { ok: false; error: SafeHtml };
const loads = new WeakMap<View, Map<string, Promise<Load>>>();
// per page, like the report state: a master grid with the same static id on another page has its own selection
const selKey = (m: RegionDef) => `__gsel_${m.pageNo}_${m.staticId}`;
const shownMasterKey = (r: RegionDef) => `__gmaster_${r.pageNo}_${r.staticId}`;
const failed = (msg: string): Load => ({ ok: false, error: alert('danger', T('Grid gagal dimuat.'), html`<p class="r-mono">${msg}</p>`) });

function loadGrid(v: View, r: RegionDef): Promise<Load> {
   let m = loads.get(v);
   if (!m) loads.set(v, m = new Map());
   let p = m.get(r.staticId);
   if (!p) m.set(r.staticId, p = loadUncached(v, r));
   return p;
}

/** The master grid's selected row: the one the user picked (if it is still among the rows shown), else the first. */
async function selection(v: View, r: RegionDef): Promise<Selection | null | 'denied'> {
   if (!r.master) return null;
   const region = v.page.regions.find(x => x.staticId === r.master!.region && x.type === 'interactive_grid');
   if (!region || !(await v.ev.allows(region))) return 'denied';
   const ml = await loadGrid(v, region);
   if (!ml.ok) return { region, pk: null, label: null };
   const { cols, rows } = ml.value;
   const pkAt = cols.findIndex(c => c.isPk);
   const picked = v.rs.query?.[P(region, 'sel')];
   if (picked !== undefined && rows.some(x => x[pkAt] === picked)) {
      v.ctx.session.state.set(selKey(region), picked);
      v.changes[selKey(region)] = picked;
   }
   const stored = v.ctx.session.state.get(selKey(region)) ?? null;
   const row = rows.find(x => x[pkAt] === stored) ?? rows[0];
   if (!row) return { region, pk: null, label: null };
   return { region, pk: row[pkAt], label: rowLabel(cols, row) };
}
/** how a row is named to the user: its first visible column that is not the key, else its key */
function rowLabel(cols: GridCol[], row: (string | null)[]): string {
   const i = cols.findIndex(c => !c.hidden && !c.isPk && row[cols.indexOf(c)] !== null);
   return String(row[i >= 0 ? i : cols.findIndex(c => c.isPk)] ?? '');
}

async function loadUncached(v: View, r: RegionDef): Promise<Load> {
   const { ctx } = v;
   const c = v.ev.c;
   const desc = await inSavepoint(c, () => gridColumns(c, ctx, r));
   if (!desc.ok) return failed(pgMessage(desc.error));
   const cols = desc.value;
   const report = asReport(r);

   // search / sort / filter / columns / aggregates / page / saved report: the interactive report's commands and state
   const reports = await listReports(ctx, r);
   const applied = applyParams(report, cols, await irState(ctx, report, reports), v.rs.query ?? {}, reports);
   if (Object.keys(v.rs.query ?? {}).some(k => k.startsWith(`${r.staticId}__`))) v.rs.irParamsApplied = true;
   // not offered on a grid: control breaks, highlights, summaries (a saved report or a typed URL may still carry them)
   const st: IrState = { ...applied.state, breaks: [], highlights: [], summary: null };
   let changed = applied.changed;
   // a problem found while applying a command survives the redirect to the clean URL; a report action's message too
   const msgKey = `__irmsg_${r.staticId}`;
   let problem = applied.problem;
   if (problem && v.rs.irParamsApplied) { ctx.session.state.set(msgKey, problem); v.changes[msgKey] = problem; }
   else if (!problem && ctx.session.state.get(msgKey)) {
      problem = ctx.session.state.get(msgKey)!;
      ctx.session.state.delete(msgKey);
      v.changes[msgKey] = null;
   }
   const done = ctx.session.state.get(okMessageKey(r)) ?? null;
   if (done) { ctx.session.state.delete(okMessageKey(r)); v.changes[okMessageKey(r)] = null; }
   // a filter or aggregate on a list-of-values column is not offered; one carried in anyway is dropped
   const lov = new Set(cols.filter(c => !filterableCols([c]).length).map(c => c.name));
   if (st.filters.some(f => lov.has(f.col)) || st.aggs.some(a => lov.has(a.col))) {
      st.filters = st.filters.filter(f => !lov.has(f.col));
      st.aggs = st.aggs.filter(a => !lov.has(a.col));
      changed = true;
   }

   // a detail grid: only the rows of the selected master row, from its first page when that row changes
   const sel = await selection(v, r);
   const master = sel === 'denied' ? { region: r, pk: null, label: null } : sel;
   if (master) {
      const shown = ctx.session.state.get(shownMasterKey(r)) ?? null;
      if (shown !== master.pk) {
         ctx.session.state.set(shownMasterKey(r), master.pk);
         v.changes[shownMasterKey(r)] = master.pk;
         if (shown !== null && st.page !== 1) { st.page = 1; changed = true; }
      }
   }
   if (changed) {
      ctx.session.state.set(stateKey(r), JSON.stringify(st));
      v.changes[stateKey(r)] = JSON.stringify(st);
   }
   const empty = { totals: null, problem, done, reports };
   if (master && master.pk === null) return { ok: true, value: { cols, st, rows: [], hasMore: false, master, ...empty } };

   const size = r.pageSize;
   const withMaster = (s: IrState) => master ? { ...s, filters: [...s.filters, { col: r.master!.column, op: 'eq', val: master.pk }] } : s;
   const run = (s: IrState) => {
      const { sql, params } = buildQuery(ctx, report, cols, withMaster(s), size + 1, (s.page - 1) * size);
      return inSavepoint(c, () => c.query({ text: sql, values: params, rowMode: 'array' }));
   };
   let res = await run(st);
   if (!res.ok && st.filters.length) {
      // a saved filter that no longer fits the data: drop the filters, keep the grid usable
      problem = T('Filter tidak dapat diterapkan dan dilepas: %0', pgMessage(res.error));
      st.filters = [];
      st.page = 1;
      ctx.session.state.set(stateKey(r), JSON.stringify(st));
      v.changes[stateKey(r)] = JSON.stringify(st);
      res = await run(st);
   }
   if (!res.ok) return failed(pgMessage(res.error));
   const idx = new Map(res.value.fields.map((f, i) => [f.name, i]));
   const rows = res.value.rows.slice(0, size).map(arr => cols.map(col => toText(arr[idx.get(col.field)!])));
   const hasMore = res.value.rows.length > size;
   // Total: over every row kept, once the last page is shown (as in a report)
   let totals: (string | null)[] | null = null;
   if (!hasMore && grouping(cols, st).aggs.length) {
      const q = aggregateQuery(ctx, report, cols, withMaster(st), null);
      const a = await inSavepoint(c, () => c.query({ text: q.sql, values: q.params, rowMode: 'array' }));
      if (a.ok) totals = (a.value.rows[0] as unknown[]).map(toText);
      else problem = T('Agregat tidak dapat dihitung: %0', pgMessage(a.error));
   }
   return { ok: true, value: { cols, st, rows, hasMore, master, totals, problem, done, reports } };
}

/**
 * The rows of a grid for CSV/Excel: what the user sees in it (search, filters, sort, the columns shown, the master row
 * the detail grid last showed), every page, up to the region's download limit. A list-of-values cell is its name.
 */
export async function gridDownloadRows(c: pg.PoolClient, ctx: Ctx, ev: { allows(r: RegionDef): Promise<boolean> }, page: { regions: RegionDef[] }, r: RegionDef):
      Promise<{ cols: { name: string; label: string; numeric: boolean }[]; rows: (string | null)[][]; truncated: boolean }> {
   const cols = await gridColumns(c, ctx, r);
   const report = asReport(r);
   const stored = await irState(ctx, report, await listReports(ctx, r));
   const st: IrState = { ...stored, breaks: [], highlights: [], summary: null };
   const shown = gridShown(cols, st);
   const out = (rows: (string | null)[][], truncated: boolean) =>
      ({ cols: shown.map(col => ({ name: col.name, label: col.label, numeric: isNum(col) })), rows, truncated });
   let query = st;
   if (r.master) {
      // a detail grid: the rows of the master row it showed last; none when its master is not open to this user
      const m = page.regions.find(x => x.staticId === r.master!.region && x.type === 'interactive_grid');
      const pk = ctx.session.state.get(shownMasterKey(r)) ?? null;
      if (!m || !(await ev.allows(m)) || pk === null) return out([], false);
      query = { ...st, filters: [...st.filters, { col: r.master.column, op: 'eq', val: pk }] };
   }
   const { sql, params } = buildQuery(ctx, report, cols, query, r.maxDownloadRows + 1, 0);
   const res = await c.query({ text: sql, values: params, rowMode: 'array' });
   const options = new Map<string, Map<string, string>>();
   for (const col of shown) {
      if (col.editType !== 'select' || !col.item) continue;
      const o = await lovOptions(c, ctx, col.item);
      if (o instanceof Error) throw o;
      options.set(col.name, new Map(o.map(x => [x.ret, x.display])));
   }
   const idx = new Map(res.fields.map((f, i) => [f.name, i]));
   const rows = res.rows.slice(0, r.maxDownloadRows).map(arr => shown.map(col => {
      const x = toText(arr[idx.get(col.field)!]);
      return x !== null && col.editType === 'select' ? options.get(col.name)?.get(x) ?? x : x;
   }));
   return out(rows, res.rows.length > r.maxDownloadRows);
}

export async function renderGrid(v: View, r: RegionDef): Promise<SafeHtml> {
   const { ctx, page, ev } = v;
   const c = ev.c;
   const load = await loadGrid(v, r);
   if (!load.ok) return load.error;
   const { cols, st, rows, hasMore, master, totals, problem, done, reports } = load.value;
   const visible = gridShown(cols, st);
   const allVisible = cols.filter(col => !col.hidden);

   // the lists of select cells, once per column
   const options = new Map<string, Map<string, string>>();
   const meta: Record<string, unknown>[] = [];
   for (const col of visible) {
      let opts: [string, string][] | undefined;
      if (col.editType === 'select' && col.item) {
         const o = await lovOptions(c, ctx, col.item);
         if (o instanceof Error) return alert('danger', T('Grid gagal dimuat.'), html`<p class="r-mono">${T('Daftar pilihan %0: %1', col.label, pgMessage(o))}</p>`);
         opts = o.map(x => [x.ret, x.display]);
         options.set(col.name, new Map(opts));
      }
      meta.push(clean({
         name: col.name, label: col.label, edit: col.editType, required: col.edit?.required || undefined,
         max: col.edit?.maxLength ?? undefined, num: isNum(col) || undefined, pk: col.isPk || undefined,
         options: opts, empty: col.editType === 'select' ? col.edit?.nullDisplay : undefined, format: col.format ?? undefined,
      }));
   }

   // what this user may do; with none of the three the grid stays a read-only report, also with JavaScript
   // a detail grid without a selected master row has nothing to add rows to
   const ops = master && master.pk === null ? { insert: false, update: false, delete: false } : await allowedOps(ev, r);
   const editable = ops.insert || ops.update || ops.delete;
   const size = r.pageSize;
   // a master grid: each row links to its details (the first detail grid on the page is where the link goes)
   const detail = page.regions.find(x => x.type === 'interactive_grid' && x.master?.region === r.staticId);
   const pkAt = cols.findIndex(col => col.isPk);
   const selected = detail ? (await loadGrid(v, detail)) : null;
   const selectedPk = selected?.ok ? selected.value.master?.pk ?? null : null;

   const base = pageUrl(ctx, page.no);
   const url = (q: Record<string, string>) => pageUrl(ctx, page.no, {}, '', Object.fromEntries(Object.entries(q).map(([k, x]) => [P(r, k), x]))) + `#${r.staticId}`;
   const formId = `grid-${r.staticId}-q`, filterFormId = `ir-${r.staticId}-f`, aggFormId = `ir-${r.staticId}-agg`;
   v.extraForms.push(html`<form id="${formId}" method="get" action="${base}#${r.staticId}" data-grid-form></form>
      <form id="${filterFormId}" method="get" action="${base}#${r.staticId}" data-grid-form></form>
      <form id="${aggFormId}" method="get" action="${base}#${r.staticId}" data-grid-form></form>`);
   const title = r.title ?? r.staticId;
   // Actions: Filter, Kolom, Total, Laporan (as a report has them), then the downloads
   const Pr = (k: string) => P(r, k);
   const filterable = filterableCols(visible);
   const colChooser = columnPanel(r, allVisible, new Set(visible.map(col => col.name)), base, Pr, true,
      new Set(allVisible.filter(fixedCol).map(col => col.name)));
   v.extraForms.push(colChooser.forms);
   const rights = await reportRights(ev, ctx, r);
   const showReports = rights.savePrivate || rights.savePublic || rights.dev || reports.some(x => x.kind !== 'primary');
   const reportUi = showReports ? reportPanel(ctx, r, st, reports, rights, base, Pr, true) : null;
   if (reportUi) v.extraForms.push(reportUi.forms);
   const current = st.report ? reports.find(x => x.id === st.report) ?? null : null;
   const aggs = grouping(cols, st).aggs;
   const aggregable = filterable.filter(col => Object.values(AGGS).some(f => f.kinds.includes(col.kind)));
   const totalPanel = html`<details class="r-ir-filter">
        <summary class="r-btn">${icon('sigma')} ${T('Total')}</summary>
        <div class="r-ir-filter__panel">
          <div class="r-field"><label class="r-label" for="${aggFormId}-f">${T('Fungsi')}</label>
            <select class="r-input" id="${aggFormId}-f" name="${P(r, 'af')}" form="${aggFormId}">${Object.entries(AGGS).map(([k, f]) => html`<option value="${k}">${f.label}</option>`)}</select></div>
          <div class="r-field"><label class="r-label" for="${aggFormId}-c">${T('Hitung dari')}</label>
            <select class="r-input" id="${aggFormId}-c" name="${P(r, 'ag')}" form="${aggFormId}">${aggregable.map(col => html`<option value="${col.name}">${col.label}</option>`)}</select></div>
          <p class="r-ir-panel__note">${T('Total dihitung dari semua baris yang lolos pencarian dan filter, tampil di bawah tabel pada halaman terakhir.')}</p>
          <button type="submit" class="r-btn r-btn--primary" form="${aggFormId}">${T('Hitung')}</button>
        </div>
      </details>`;
   const chip = (text: SafeHtml | string, q: Record<string, string>, label: string) =>
      html`<span class="r-chip">${text} <a href="${url(q)}" data-grid-nav aria-label="${label}">${icon('x')}</a></span>`;
   const chips: SafeHtml[] = [];
   if (current) chips.push(html`<span class="r-chip r-chip--report">${icon('save')} ${T('Laporan: %0', current.name)}</span>`);
   if (st.cols && visible.length < allVisible.length) chips.push(chip(T('Kolom: %0 dari %1', visible.length, allVisible.length), { cols: 'all' }, T('Tampilkan semua kolom')));
   aggs.forEach(a => {
      const text = `${AGGS[a.fn]!.label} ${a.c.label}`;
      chips.push(chip(text, { ra: String(st.aggs.findIndex(x => x.col === a.col && x.fn === a.fn)) }, T('Hapus %0', text)));
   });
   if (st.q.trim()) chips.push(chip(T('Cari: “%0”', st.q), { rf: '-1' }, T('Hapus pencarian %0', st.q)));
   st.filters.forEach((f, i) => { const text = conditionText(cols, f); chips.push(chip(text, { rf: String(i) }, T('Hapus filter %0', text))); });
   const changedSort = JSON.stringify(st.sort) !== JSON.stringify(r.defaultSort);
   const toolbar = html`<div class="r-ir-toolbar r-grid__toolbar">
      <label class="r-search"><span class="r-sr-only">${T('Cari di %0', title)}</span>${icon('search')}
        <input class="r-input" type="search" name="${P(r, 'q')}" value="${st.q}" form="${formId}" placeholder="${T('Cari…')}"></label>
      <button type="submit" class="r-btn" form="${formId}">${T('Cari')}</button>
      ${filterable.length ? filterPanel(r, filterable, filterFormId) : ''}
      ${colChooser.panel}
      ${aggregable.length ? totalPanel : ''}
      ${reportUi ? reportUi.panel : ''}
      ${chips.length || changedSort ? html`<a class="r-btn r-btn--ghost" href="${url({ reset: '1' })}" data-grid-nav>${T('Atur ulang')}</a>` : ''}
      <a class="r-btn r-btn--ghost" href="${downloadUrl(ctx, page.no, r, 'csv')}" download>${icon('download')} CSV</a>
      <a class="r-btn r-btn--ghost" href="${downloadUrl(ctx, page.no, r, 'xlsx')}" download>${icon('download')} Excel</a>
      ${editable ? html`<div class="r-ir-toolbar__end" data-grid-edit-tools hidden>
        ${ops.insert ? html`<button type="button" class="r-btn" data-grid-add>${icon('plus')} ${T('Tambah baris')}</button>` : ''}
        <button type="button" class="r-btn r-btn--primary" data-grid-save disabled>${T('Simpan')}</button>
      </div>` : ''}
   </div>
   ${problem ? html`<div class="r-ir-problem">${alert('warning', problem)}</div>` : ''}
   ${done ? html`<div class="r-ir-problem">${alert('success', done)}</div>` : ''}
   ${chips.length ? html`<div class="r-chips" aria-label="${T('Filter aktif')}">${chips}</div>` : ''}`;
   // Total: one row under the rows, each column with its aggregates (as a report's total row)
   const foot = totals && rows.length ? html`<tfoot><tr class="r-table__agg">${visible.map((col, ci) => {
      const lines = aggs.flatMap((a, ai) => a.col === col.name
         ? [html`<span class="r-agg"><span class="r-agg__fn">${AGGS[a.fn]!.label}</span> ${aggValue(totals[ai] ?? null, a.fn, col)}</span>`] : []);
      const cls = raw(` class="${isNum(col) ? 'r-num ' : ''}r-table__agg-cell"`);
      const inner = html`${ci === 0 ? html`<span class="r-agg__row">${T('Total')}</span>` : ''}${lines}`;
      return ci === 0 ? html`<th scope="row"${cls}>${inner}</th>` : html`<td${cls}>${inner}</td>`;
   })}${detail ? html`<td class="r-grid__detail"></td>` : ''}<td class="r-grid__act"></td></tr></tfoot>` : html``;

   const first = (st.page - 1) * size + 1;
   const status = rows.length ? (hasMore ? T('Baris %0–%1', first, first + rows.length - 1) : T('Baris %0–%1 dari %1', first, first + rows.length - 1)) : T('Tidak ada baris');
   const head = visible.map(col => {
      const num = isNum(col) ? raw(' class="r-num"') : html``;
      const req = col.edit?.required && col.editType && (ops.insert || ops.update) ? html`<span class="r-req" aria-hidden="true"> *</span>` : html``;
      if (!col.sortable) return html`<th scope="col"${num} data-col-head="${col.name}">${col.label}${req}</th>`;
      const active = st.sort?.col === col.name;
      const nextDir = active && st.sort!.dir === 'asc' ? 'desc' : 'asc';
      const ariaSort = active ? raw(` aria-sort="${st.sort!.dir === 'asc' ? 'ascending' : 'descending'}"`) : html``;
      const ic = active ? icon(st.sort!.dir === 'asc' ? 'arrow-up' : 'arrow-down') : html``;
      return html`<th scope="col"${num}${ariaSort} data-col-head="${col.name}"><a class="r-sort" href="${url({ sort: col.name, dir: nextDir })}" data-grid-nav>${col.label}${req}${ic}<span class="r-sr-only">${nextDir === 'asc' ? T(', urutkan naik') : T(', urutkan turun')}</span></a></th>`;
   });
   const detailTitle = detail ? detail.title ?? detail.staticId : '';
   // link columns: only to pages this user may open (otherwise the value is plain text, as in a report)
   const linkOk = new Map<string, boolean>();
   for (const col of visible) if (col.link) linkOk.set(col.name, await canOpen(v, col.link.page));
   const cellHtml = (col: GridCol, vv: string | null, row: Record<string, string | null>) => {
      const shown = shownValue(col, vv, options);
      if (!col.link || !linkOk.get(col.name) || shown === '') return html`${shown}`;
      const dlg = dialogAttrs(ctx, col.link);
      // a modal page opens over the grid; any other page reloads it, so unsaved changes are confirmed (data-grid-nav)
      return html`<a class="r-cell-link" href="${targetUrl(ctx, col.link, row)}"${dlg}${String(dlg) ? html` data-grid-dialog` : html` data-grid-nav`}>${shown}</a>`;
   };
   const body = rows.map(vals => {
      const byName = Object.fromEntries(cols.map((col, i) => [col.name, vals[i]]));
      const pk = pkKey(cols, byName);
      const isSel = detail && vals[pkAt] !== null && vals[pkAt] === selectedPk;
      const act = detail && vals[pkAt] !== null
         ? html`<a class="r-btn r-btn--sm r-btn--ghost" href="${pageUrl(ctx, page.no, {}, '', { [P(r, 'sel')]: vals[pkAt]! })}#${detail.staticId}" data-grid-nav${isSel ? raw(' aria-current="true"') : ''}>${icon('chevron-right')}${detailTitle}<span class="r-sr-only"> ${T('untuk %0', rowLabel(cols, vals))}</span></a>`
         : html``;
      return html`<tr data-row data-pk="${pk}" data-rv="${rowToken(ctx, page.no, r, pk, vals)}"${isSel ? raw(' class="r-grid__row--selected"') : ''}>${visible.map(col => {
         const vv = byName[col.name];
         return html`<td data-col="${col.name}" data-value="${editValue(col, vv)}"${isNum(col) ? raw(' class="r-num"') : ''}>${cellHtml(col, vv, byName)}</td>`;
      })}${detail ? html`<td class="r-grid__detail">${act}</td>` : ''}<td class="r-grid__act"></td></tr>`;
   });
   const masterTitle = master && master.region !== r ? master.region.title ?? master.region.staticId : null;
   const context = !master ? html``
      : master.pk === null
         ? html``
         : html`<p class="r-grid__context" data-grid-context>${masterTitle ?? ''}: <strong>${master.label ?? ''}</strong></p>`;
   const emptyText = master && master.pk === null
      ? (masterTitle ? T('Pilih baris di %0 untuk melihat %1.', masterTitle, title) : T('Belum ada baris yang dipilih.'))
      : r.emptyText ?? (st.q.trim() || st.filters.length ? T('Tidak ada data yang cocok.') : T('Belum ada data.'));

   return html`<div class="r-grid" data-grid="${r.staticId}" data-grid-url="${gridSaveUrl(ctx, page.no, r)}"${master && master.region !== r ? html` data-grid-master="${master.region.staticId}"` : ''}>
   ${editable ? html`<script type="application/json" data-grid-meta>${raw(jsonForHtml(clean({ columns: meta, ops, master: master?.pk ?? undefined })))}</script>` : ''}
   ${context}
   ${toolbar}
   <div class="r-grid__problems" data-grid-problems hidden></div>
   <p class="r-sr-only" aria-live="polite" data-grid-status>${status}</p>
   <div class="r-table-wrap" tabindex="0" role="group" aria-label="Tabel ${title}">
     <table class="r-table r-grid__table" data-grid-table>
       <caption class="r-sr-only">${title}</caption>
       <thead><tr>${head}${detail ? html`<th scope="col" class="r-grid__detail"><span class="r-sr-only">${detailTitle}</span></th>` : ''}<th scope="col" class="r-grid__act"><span class="r-sr-only">${T('Aksi baris')}</span></th></tr></thead>
       <tbody>${body}</tbody>
       ${foot}
     </table>
   </div>
   ${rows.length ? '' : html`<p class="r-grid__empty" data-grid-empty>${emptyText}</p>`}
   <div class="r-pagination">
     <span>${status}</span>
     <nav class="r-pagination__nav" aria-label="${T('Halaman %0', title)}">
       ${st.page > 1 ? html`<a class="r-btn r-btn--sm r-btn--icon" href="${url({ p: String(st.page - 1) })}" data-grid-nav aria-label="${T('Halaman sebelumnya')}">${icon('chevron-left')}</a>` : html`<span class="r-btn r-btn--sm r-btn--icon" aria-disabled="true">${icon('chevron-left')}</span>`}
       ${hasMore ? html`<a class="r-btn r-btn--sm r-btn--icon" href="${url({ p: String(st.page + 1) })}" data-grid-nav aria-label="${T('Halaman berikutnya')}">${icon('chevron-right')}</a>` : html`<span class="r-btn r-btn--sm r-btn--icon" aria-disabled="true">${icon('chevron-right')}</span>`}
     </nav>
   </div>
   </div>`;
}

function clean(o: Record<string, unknown>): Record<string, unknown> {
   for (const [k, x] of Object.entries(o)) if (x === undefined || x === null) delete o[k];
   return o;
}

// --- save -------------------------------------------------------------------------------------------------------
export interface GridProblem { row: string; col: string | null; message: string }
export type GridSaveResult =
   | { status: 200; body: { inserted: number; updated: number; deleted: number; message?: string } }
   | { status: 400 | 409 | 422; body: { error: string; problems?: GridProblem[] } };

interface Change { id: string; op: 'insert' | 'update' | 'delete'; pk: string; rv: string; values: Record<string, string | null> }
const MAX_CHANGES = 500;

/** What the browser sent, shaped and limited; anything unexpected is a 400 (not a cell problem). */
function readChanges(body: Record<string, unknown>, cols: GridCol[]): Change[] | string {
   const list = body.changes;
   if (!Array.isArray(list) || !list.length) return T('Tidak ada perubahan yang dikirim.');
   if (list.length > MAX_CHANGES) return T('Paling banyak %0 baris sekali simpan.', MAX_CHANGES);
   const editable = new Map(cols.filter(c => c.editType).map(c => [c.name, c]));
   const out: Change[] = [];
   for (const x of list as Record<string, unknown>[]) {
      if (!x || typeof x !== 'object') return T('Perubahan tidak dikenali.');
      const op = x.op;
      if (op !== 'insert' && op !== 'update' && op !== 'delete') return T('Perubahan tidak dikenali.');
      const values: Record<string, string | null> = {};
      const sent = (x.values ?? {}) as Record<string, unknown>;
      if (typeof sent !== 'object') return T('Perubahan tidak dikenali.');
      for (const [k, val] of Object.entries(sent)) {
         if (!editable.has(k)) return T('Kolom %0 tidak bisa diubah di grid ini.', k);
         if (val !== null && typeof val !== 'string') return T('Perubahan tidak dikenali.');
         values[k] = val === null || val.trim() === '' ? null : val;
      }
      if (op !== 'insert' && (typeof x.pk !== 'string' || typeof x.rv !== 'string')) return T('Baris yang diubah tidak dikenali.');
      out.push({ id: String(x.id ?? out.length), op, pk: typeof x.pk === 'string' ? x.pk : '', rv: typeof x.rv === 'string' ? x.rv : '', values });
   }
   return out;
}

/** a value from the editor, as stored: date-time back to "YYYY-MM-DD HH:MM", decimal comma to point */
function storedValue(col: GridCol, v: string | null): string | null {
   if (v === null) return null;
   if (col.editType === 'datetime') return v.replace('T', ' ');
   // a column shown as id-ID (format number/integer) is typed that way too: "7.250.000", "1.234,5"
   if (col.editType === 'number') return col.format === 'number' || col.format === 'integer' ? numberFromId(v) : v.trim().replace(',', '.');
   return v;
}

/** The row operations this user may do on the grid: offered by the spec, and allowed by its authorization scheme. */
export async function allowedOps(ev: Evaluator, r: RegionDef): Promise<Record<GridOp, boolean>> {
   const out = { insert: false, update: false, delete: false };
   for (const op of GRID_OPS) {
      const rule = r.gridOps[op];
      out[op] = rule.allowed && (await ev.authorized(rule.authzId));
   }
   return out;
}
const GRID_OPS: GridOp[] = ['insert', 'update', 'delete'];
const OP_DENIED: Record<GridOp, string> = {
   insert: 'Anda tidak berhak menambah baris di grid ini.',
   update: 'Anda tidak berhak mengubah baris di grid ini.',
   delete: 'Anda tidak berhak menghapus baris di grid ini.',
};

/** Run fn in a savepoint that is always rolled back: validations never change data. */
async function withoutChanges<T>(c: pg.PoolClient, fn: () => Promise<T>): Promise<T> {
   await c.query('savepoint rpx_val');
   try {
      return await fn();
   } finally {
      await c.query('rollback to savepoint rpx_val');
      await c.query('release savepoint rpx_val');
   }
}

/**
 * The page's validations for this grid, once per new or changed row. The row's columns (all of them: for a changed
 * row the stored values with the changes laid over) are bound by column name, like :GAJI, and :APEX$ROW_STATUS is
 * C (created) or U (updated). Returns the problems, each on the rule's column (or on the row when it names none).
 */
async function validateRows(c: pg.PoolClient, ctx: Ctx, page: PageDef, r: RegionDef, rows: { ch: Change; vals: Record<string, string | null> }[],
                            skip: Set<string>): Promise<GridProblem[]> {
   const rules = page.validations.filter(v => v.region === r.staticId);
   const problems: GridProblem[] = [];
   if (!rules.length) return problems;
   for (const { ch, vals } of rows) {
      if (skip.has(ch.id)) continue;           // a row with a wrong cell is fixed first
      const state = new Map(ctx.session.state);
      for (const [k, v] of Object.entries(vals)) state.set(k, v);
      state.set('APEX$ROW_STATUS', ch.op === 'insert' ? 'C' : 'U');
      const rowCtx: Ctx = { ...ctx, session: { ...ctx.session, state } };
      const ev = new Evaluator(c, rowCtx, '');
      await withoutChanges(c, async () => {
         for (const rule of rules) {
            if (rule.column && problems.some(x => x.row === ch.id && x.col === rule.column)) continue;
            if (!(await ev.holds(rule.condition))) continue;
            const message = await checkRule(ev, rule, rule.column);
            if (message !== null) problems.push({ row: ch.id, col: rule.column, message });
         }
      });
   }
   await syncItems(c, ctx);                    // developer code after this sees the session again, not the last row
   return problems;
}

// --- row processes ------------------------------------------------------------------------------------------
/** the built-in row DML, when the spec lists no ig_dml process for the grid */
const BUILTIN_DML: ProcessDef = {
   name: 'ig_dml', point: 'after_submit', type: 'ig_dml', regionId: null, code: null, whenButton: null, successMsg: null, errorMsg: null, condition: null,
};
type RowStep = ProcessDef;

/**
 * A grid's row processes (padanan processes whose Editable Region is the grid): plpgsql and ig_dml processes that
 * name it, in spec order. They run when the grid is saved, once per changed row, never on page submit.
 */
export function gridRowProcesses(page: PageDef, r: RegionDef): ProcessDef[] {
   return page.processes.filter(p => p.regionId === r.id && (p.type === 'plpgsql' || p.type === 'ig_dml'));
}
/** what runs per row: the row processes, with the built-in DML first when none of them is the ig_dml process */
function gridRowSteps(page: PageDef, r: RegionDef): RowStep[] {
   const procs = gridRowProcesses(page, r);
   return procs.some(p => p.type === 'ig_dml') ? procs : [BUILTIN_DML, ...procs];
}
/** true for a process that belongs to a grid's save, not to the page's submit */
export function isGridRowProcess(page: PageDef, p: ProcessDef): boolean {
   return !!p.regionId && page.regions.some(r => r.id === p.regionId && r.type === 'interactive_grid');
}
/** the session as a row process or a row condition sees it: the row's columns and :APEX$ROW_STATUS laid over it */
function withRow(ctx: Ctx, vals: Record<string, string | null>, status: 'C' | 'U' | 'D'): Ctx {
   const state = new Map(ctx.session.state);
   for (const [k, v] of Object.entries(vals)) state.set(k, v);
   state.set('APEX$ROW_STATUS', status);
   return { ...ctx, session: { ...ctx.session, state } };
}
/**
 * The built-in insert, update or delete of one row. Returns the row as stored after an insert or update, so the
 * processes after it see a generated key or what a trigger changed; null when nothing was written and for a delete.
 */
async function rowDml(c: pg.PoolClient, ch: Change, table: string, where: string, pkVals: (string | null)[], selectList: string): Promise<unknown[] | null> {
   if (ch.op === 'delete') {
      await c.query(`delete from ${table} where ${where}`, pkVals);
      return null;
   }
   const set = Object.entries(ch.values);
   if (ch.op === 'update') {
      if (!set.length) return null;
      const assign = set.map(([k], n) => `${quoteIdent(k.toLowerCase())} = $${pkVals.length + n + 1}`).join(', ');
      const r = await c.query({ text: `update ${table} set ${assign} where ${where} returning ${selectList}`, values: [...pkVals, ...set.map(([, x]) => x)], rowMode: 'array' });
      return (r.rows[0] as unknown[] | undefined) ?? null;
   }
   // insert: empty cells are left out so column defaults apply
   const filled = set.filter(([, x]) => x !== null);
   const text = filled.length
      ? `insert into ${table} (${filled.map(([k]) => quoteIdent(k.toLowerCase())).join(', ')}) values (${filled.map((_, n) => `$${n + 1}`).join(', ')}) returning ${selectList}`
      : `insert into ${table} default values returning ${selectList}`;
   const r = await c.query({ text, values: filled.map(([, x]) => x), rowMode: 'array' });
   return (r.rows[0] as unknown[] | undefined) ?? null;
}

export async function saveGrid(ctx: Ctx, page: PageDef, r: RegionDef, body: Record<string, unknown>): Promise<GridSaveResult> {
   const c = await connectUserCode(ctx.pool, ctx.app.dbRole);
   const untrace = ctx.debug?.trace(c);
   const ev = new Evaluator(c, ctx, '');
   try {
      await c.query('begin');
      await enterUserCode(c, userCtx(ctx));
      const denial = await ev.pageDenial(page);
      if (denial) throw new HttpError(403, T('Akses ditolak'), denial.errorMsg);
      if (!(await ev.allows(r))) throw new HttpError(403, T('Akses ditolak'), T('Grid ini tidak tersedia untuk Anda.'));
      const cols = await gridColumns(c, ctx, r);
      const changes = readChanges(body, cols);
      if (typeof changes === 'string') { await c.query('rollback'); return { status: 400, body: { error: changes } }; }

      // 0. the operations this user may do (the browser does not offer the others; a crafted request is refused whole)
      const ops = await allowedOps(ev, r);
      const denied = GRID_OPS.find(op => !ops[op] && changes.some(ch => ch.op === op));
      if (denied) throw new HttpError(403, T('Akses ditolak'), T(OP_DENIED[denied]));

      // 0b. a detail grid works on the rows of one master row: it must still exist, and the user must see its grid
      let masterPk: string | null = null;
      if (r.master) {
         const m = page.regions.find(x => x.staticId === r.master!.region && x.type === 'interactive_grid');
         if (!m || !(await ev.allows(m))) throw new HttpError(403, T('Akses ditolak'), T('Grid ini tidak tersedia untuk Anda.'));
         if (typeof body.master !== 'string' || !body.master) { await c.query('rollback'); return { status: 400, body: { error: T('Pilih baris induknya dulu.') } }; }
         const mPk = m.columns.find(col => col.isPk)!;
         const found = await inSavepoint(c, () => c.query(`select 1 from ${quoteQualified(m.source!)} where ${quoteIdent(mPk.name.toLowerCase())}::text = $1`, [body.master]));
         if (!found.ok || !found.value.rowCount) {
            await c.query('rollback');
            return { status: 409, body: { error: T('Baris %0 yang dipilih sudah tidak ada. Muat ulang halaman.', m.title ?? m.staticId) } };
         }
         masterPk = body.master;
      }

      // 1. every value checked like a page item; required cells of new rows must be filled
      const problems: GridProblem[] = [];
      const byName = new Map(cols.map(col => [col.name, col]));
      for (const ch of changes) {
         if (ch.op === 'delete') continue;
         for (const [name, raw_] of Object.entries(ch.values)) {
            const col = byName.get(name)!;
            const val = storedValue(col, raw_);
            ch.values[name] = val;
            if (val === null) {
               if (col.edit?.required) problems.push({ row: ch.id, col: name, message: T('%0 wajib diisi.', col.label) });
               continue;
            }
            if (col.edit?.maxLength && [...val].length > col.edit.maxLength) {
               problems.push({ row: ch.id, col: name, message: T('%0 maksimal %1 karakter.', col.label, col.edit.maxLength) });
               continue;
            }
            const p = await checkValue(c, ctx, col.item!, val);
            if (p) problems.push({ row: ch.id, col: name, message: p.message });
         }
         if (ch.op === 'insert') {
            for (const col of cols) {
               if (col.editType && col.edit?.required && !(col.name in ch.values)) problems.push({ row: ch.id, col: col.name, message: T('%0 wajib diisi.', col.label) });
            }
         }
      }

      // new rows of a detail grid belong to the selected master row
      if (r.master) for (const ch of changes) if (ch.op === 'insert') ch.values[r.master.column] = masterPk;

      // 2. changed and deleted rows: locked, and still as they were shown (someone else may have changed them)
      const table = quoteQualified(r.source!);
      const pkCols = cols.filter(col => col.isPk);
      const where = pkCols.map((col, n) => `${quoteIdent(col.name.toLowerCase())} = $${n + 1}`).join(' and ');
      const selectList = cols.map(col => quoteIdent(col.name.toLowerCase())).join(', ');
      const pkOf = new Map<Change, (string | null)[]>();
      const conflicts: GridProblem[] = [];
      const rows: { ch: Change; vals: Record<string, string | null> }[] = [];
      const deletedRows = new Map<Change, Record<string, string | null>>();
      for (const ch of changes) {
         if (ch.op === 'insert') {
            rows.push({ ch, vals: { ...Object.fromEntries(cols.map(col => [col.name, null])), ...ch.values } });
            continue;
         }
         let pkVals: (string | null)[] = [];
         try { pkVals = JSON.parse(ch.pk); } catch { pkVals = []; }
         if (!Array.isArray(pkVals) || pkVals.length !== pkCols.length || pkVals.some(x => x !== null && typeof x !== 'string')) {
            await c.query('rollback');
            return { status: 400, body: { error: T('Baris yang diubah tidak dikenali.') } };
         }
         pkOf.set(ch, pkVals);
         const cur = await c.query({ text: `select ${selectList} from ${table} where ${where} for update`, values: pkVals, rowMode: 'array' });
         const current = cur.rowCount ? (cur.rows[0] as unknown[]).map(toText) : null;
         const state = current ? checkToken(ctx, page.no, r, ch.pk, ch.rv, current) : 'missing';
         if (state === 'forged') {
            await c.query('rollback');
            return { status: 400, body: { error: T('Baris yang diubah tidak dikenali. Muat ulang halaman lalu coba lagi.') } };
         }
         if (state === 'missing') { conflicts.push({ row: ch.id, col: null, message: T('Baris ini sudah dihapus pengguna lain.') }); continue; }
         if (state === 'changed') {
            conflicts.push({ row: ch.id, col: null, message: T('Baris ini diubah pengguna lain sejak Anda membukanya. Muat ulang grid untuk melihat versi terbaru.') });
            continue;
         }
         if (r.master && current![cols.findIndex(col => col.name === r.master!.column)] !== masterPk) {
            conflicts.push({ row: ch.id, col: null, message: T('Baris ini bukan milik baris induk yang dipilih. Muat ulang grid.') });
            continue;
         }
         const stored = Object.fromEntries(cols.map((col, i) => [col.name, current![i]]));
         if (ch.op === 'update') rows.push({ ch, vals: { ...stored, ...ch.values } });
         else deletedRows.set(ch, stored);
      }
      if (conflicts.length) {
         await c.query('rollback');
         return { status: 409, body: { error: T('Perubahan belum disimpan. Tidak ada baris yang berubah.'), problems: [...conflicts, ...problems] } };
      }

      // 3. the page's validations for this grid, per new or changed row
      problems.push(...await validateRows(c, ctx, page, r, rows, new Set(problems.map(x => x.row))));
      if (problems.length) {
         await c.query('rollback');
         return { status: 422, body: { error: T('Perubahan belum disimpan. Perbaiki isian yang ditandai.'), problems } };
      }

      // 4. per row, in its own savepoint so an error is reported on its row: the grid's row processes in order. The
      //    built-in insert / update / delete is one of them (ig_dml without code; first when the spec lists none);
      //    the others run PL/pgSQL with the row's columns as binds and :APEX$ROW_STATUS = C, U or D.
      const steps = gridRowSteps(page, r);
      const fullRow = new Map<Change, Record<string, string | null>>(rows.map(x => [x.ch, x.vals]));
      const messages = new Set<string>();
      let inserted = 0, updated = 0, deleted = 0;
      for (const ch of changes) {
         const pkVals = pkOf.get(ch) ?? [];
         let vals = fullRow.get(ch) ?? deletedRows.get(ch) ?? {};
         const status = ch.op === 'insert' ? 'C' : ch.op === 'update' ? 'U' : 'D';
         let step: RowStep | null = null;
         const done: string[] = [];
         const run = await inSavepoint(c, async () => {
            for (const s of steps) {
               step = s;
               if (s === BUILTIN_DML || (s.type === 'ig_dml' && !s.code)) {
                  const back = await rowDml(c, ch, table, where, pkVals, selectList);
                  if (back) vals = Object.fromEntries(cols.map((col, i) => [col.name, toText(back[i])]));
                  continue;
               }
               const rowCtx = withRow(ctx, vals, status);
               if (!(await new Evaluator(c, rowCtx, '').holds(s.condition))) {
                  ctx.debug?.log(`process ${s.name}`, `baris ${status}: dilewati, kondisi tidak terpenuhi`);
                  continue;
               }
               await syncItems(c, rowCtx);
               await c.query(wrapDoBlock(translateBinds(s.code!, 'plpgsql').text));
               ctx.debug?.log(`process ${s.name}`, `baris ${status} dijalankan`);
               if (s.successMsg) done.push(s.successMsg);
            }
         });
         if (!run.ok) {
            const s = step as RowStep | null;
            const custom = s && s !== BUILTIN_DML ? s : null;
            const raw = pgMessage(run.error);
            ctx.debug?.log(custom ? `process ${custom.name}` : 'grid', `baris ${status} gagal: ${raw}`);
            const detail = (await userMessage(c, ctx, run.error, { page: page.no, component: custom ? `process ${custom.name}` : `grid ${r.staticId}` })).text;
            problems.push({ row: ch.id, col: null, message: custom && custom.errorMsg ? `${custom.errorMsg} (${detail})` : detail });
            continue;
         }
         for (const m of done) messages.add(m);
         if (ch.op === 'insert') inserted++; else if (ch.op === 'delete') deleted++; else updated++;
      }
      if (steps.some(x => x !== BUILTIN_DML)) await syncItems(c, ctx);   // code after this sees the session, not the last row
      if (problems.length) {
         await c.query('rollback');
         return { status: 422, body: { error: T('Perubahan belum disimpan. Tidak ada baris yang berubah.'), problems } };
      }
      await c.query('commit');
      return { status: 200, body: messages.size ? { inserted, updated, deleted, message: [...messages].join(' ') } : { inserted, updated, deleted } };
   } catch (e) {
      await c.query('rollback').catch(() => {});
      throw e;
   } finally {
      untrace?.();
      c.release();
      await ev.flush();
   }
}
