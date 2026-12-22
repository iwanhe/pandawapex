import type pg from 'pg';
import { translateBinds } from './bind.ts';
import { toText } from './db.ts';
import { html, raw, type SafeHtml } from './html.ts';
import type { ColumnDef, RegionDef } from './model.ts';
import { alert, icon } from './templates.ts';
import { inSavepoint, pgMessage, type Ctx } from './usercode.ts';
import { bindValues } from './session.ts';
import { canOpen, dialogAttrs, pageUrl, targetUrl, type View } from './runtime.ts';
import { columnPanel, listReports, reportPanel, reportRights, startState, type SavedReport } from './saved-report.ts';

// Interactive report: search over all searchable columns, sort by a column, column filters, paging,
// CSV/XLSX download. The developer's SQL is wrapped, never edited: user input only ever becomes
// a bind parameter, and column names come from the query's own result (whitelist).

export interface IrFilter { col: string; op: string; val: string | null }
/** an aggregate the user asked for: shown per group (control break) and for the whole report */
export interface IrAgg { col: string; fn: string }
export interface IrState {
   q: string; sort: { col: string; dir: 'asc' | 'desc' } | null; filters: IrFilter[]; page: number;
   /** columns chosen to show (in the spec's order); null = every column that is not hidden */
   cols: string[] | null;
   /** the saved report open (rpx.saved_reports id); null = the primary report */
   report: string | null;
   /** control break: rows are grouped by these columns, in this order (at most 2) */
   breaks: string[];
   /** aggregates (at most 6) */
   aggs: IrAgg[];
}

const EMPTY: IrState = { q: '', sort: null, filters: [], page: 1, cols: null, report: null, breaks: [], aggs: [] };
export const MAX_BREAKS = 2, MAX_AGGS = 6;
/** a report's search/sort/filters, per page: two pages may use the same static id (e.g. grid_karyawan) */
export const stateKey = (r: RegionDef) => `__ir_${r.pageNo}_${r.staticId}`;
/** a fresh report: the region's default sort, nothing else */
export const initial = (r: RegionDef): IrState => ({ ...EMPTY, sort: r.defaultSort, filters: [] });
export const P = (r: RegionDef, k: string) => `${r.staticId}__${k}`;

export type Kind = 'number' | 'date' | 'timestamp' | 'boolean' | 'text';
const NUMERIC = new Set([20, 21, 23, 26, 700, 701, 1700]);
function kindOf(oid: number): Kind {
   if (NUMERIC.has(oid)) return 'number';
   if (oid === 1082) return 'date';
   if (oid === 1114 || oid === 1184) return 'timestamp';
   if (oid === 16) return 'boolean';
   return 'text';
}

const OPS: Record<string, { label: string; kinds: Kind[]; sql: string; needsValue: boolean }> = {
   contains: { label: 'berisi', kinds: ['text'], sql: 'ilike', needsValue: true },
   eq: { label: '=', kinds: ['text', 'number', 'date', 'timestamp', 'boolean'], sql: '=', needsValue: true },
   ne: { label: '≠', kinds: ['text', 'number', 'date', 'timestamp', 'boolean'], sql: '<>', needsValue: true },
   lt: { label: '<', kinds: ['number', 'date', 'timestamp'], sql: '<', needsValue: true },
   le: { label: '≤', kinds: ['number', 'date', 'timestamp'], sql: '<=', needsValue: true },
   gt: { label: '>', kinds: ['number', 'date', 'timestamp'], sql: '>', needsValue: true },
   ge: { label: '≥', kinds: ['number', 'date', 'timestamp'], sql: '>=', needsValue: true },
   null: { label: 'kosong', kinds: ['text', 'number', 'date', 'timestamp', 'boolean'], sql: 'is null', needsValue: false },
   notnull: { label: 'tidak kosong', kinds: ['text', 'number', 'date', 'timestamp', 'boolean'], sql: 'is not null', needsValue: false },
};

export interface Col extends ColumnDef { field: string; kind: Kind }

/** aggregate functions; count counts the values that are not empty */
export const AGGS: Record<string, { label: string; kinds: Kind[]; sql: (q: string) => string }> = {
   sum: { label: 'Jumlah', kinds: ['number'], sql: q => `sum(${q}::numeric)` },
   avg: { label: 'Rata-rata', kinds: ['number'], sql: q => `avg(${q}::numeric)` },
   min: { label: 'Minimum', kinds: ['number', 'date', 'timestamp'], sql: q => `min(${q})` },
   max: { label: 'Maksimum', kinds: ['number', 'date', 'timestamp'], sql: q => `max(${q})` },
   count: { label: 'Banyaknya', kinds: ['text', 'number', 'date', 'timestamp', 'boolean'], sql: q => `count(${q})` },
};
/** The breaks and aggregates that still fit the report (a saved report may name a column the developer removed). */
export function grouping(cols: Col[], st: IrState): { breaks: Col[]; aggs: (IrAgg & { c: Col })[] } {
   const usable = (n: string) => cols.find(c => c.name === n && !c.hidden);
   const breaks = [...new Set(st.breaks)].map(usable).filter((c): c is Col => !!c).slice(0, MAX_BREAKS);
   const aggs = st.aggs.flatMap(a => { const c = usable(a.col); return c && AGGS[a.fn]?.kinds.includes(c.kind) ? [{ ...a, c }] : []; }).slice(0, MAX_AGGS);
   return { breaks, aggs };
}

export function readState(ctx: Ctx, r: RegionDef): IrState {
   return storedState(ctx, r) ?? initial(r);
}
function storedState(ctx: Ctx, r: RegionDef): IrState | null {
   try {
      const raw_ = ctx.session.state.get(stateKey(r));
      return raw_ ? { ...EMPTY, ...JSON.parse(raw_) } : null;
   } catch {
      return null;
   }
}
/**
 * The state of an interactive report: the one in the session, else where the user starts (their default private
 * report, else the primary saved report, else the spec's settings).
 */
export async function irState(ctx: Ctx, r: RegionDef, reports: SavedReport[]): Promise<IrState> {
   return storedState(ctx, r) ?? startState(reports, initial(r));
}
/** The columns shown: the chosen ones still in the report, else every column that is not hidden. */
export function shownCols<C extends ColumnDef>(cols: C[], st: IrState): C[] {
   const visible = cols.filter(c => !c.hidden);
   if (!st.cols) return visible;
   const chosen = new Set(st.cols);
   const shown = visible.filter(c => chosen.has(c.name));
   return shown.length ? shown : visible;
}

/** Columns of the report: the declared ones (or every field), bound to the real field names and types. */
export async function describe(c: pg.PoolClient, ctx: Ctx, r: RegionDef): Promise<Col[]> {
   const t = translateBinds((r.source ?? 'select 1').trim().replace(/;\s*$/, ''), 'sql', { castText: true });
   const vals = bindValues(ctx.app, ctx.session);
   const res = await c.query({ text: `select * from (${t.text}) rpx_q limit 0`, values: t.names.map(n => vals[n] ?? null), rowMode: 'array' });
   const fields = new Map(res.fields.map(f => [f.name.toUpperCase(), f]));
   const declared: ColumnDef[] = r.columns.length ? r.columns : res.fields.map(f => ({
      name: f.name.toUpperCase(), label: f.name, dataType: 'text', isPk: false, hidden: false, link: null, searchable: true, sortable: true, format: null,
   }));
   return declared.filter(d => fields.has(d.name)).map(d => {
      const f = fields.get(d.name)!;
      return { ...d, field: f.name, kind: d.dataType === 'number' ? 'number' : kindOf(f.dataTypeID) };
   });
}

export const quoteField = (f: string) => `rpx_q."${f.replace(/"/g, '""')}"`;
const likeEscape = (s: string) => s.replace(/[\\%_]/g, m => `\\${m}`);

function validValue(kind: Kind, v: string): boolean {
   if (kind === 'number') return /^-?\d+([.,]\d+)?$/.test(v.trim());
   if (kind === 'date' || kind === 'timestamp') return /^\d{4}-\d{2}-\d{2}( \d{2}:\d{2}(:\d{2})?)?$/.test(v.trim());
   if (kind === 'boolean') return /^(true|false|y|n|ya|tidak|1|0)$/i.test(v.trim());
   return true;
}

/** The developer's query with the report's search and filters applied, without order or paging. */
function filtered(ctx: Ctx, r: RegionDef, cols: Col[], st: IrState) {
   const t = translateBinds((r.source ?? 'select 1').trim().replace(/;\s*$/, ''), 'sql', { castText: true });
   const vals = bindValues(ctx.app, ctx.session);
   const params: unknown[] = t.names.map(n => vals[n] ?? null);
   const bind = (v: unknown) => { params.push(v); return `$${params.length}`; };
   const where: string[] = [];
   const visible = shownCols(cols, st);
   if (st.q.trim()) {
      const searchable = visible.filter(c => c.searchable);
      if (searchable.length) {
         const p = bind(`%${likeEscape(st.q.trim())}%`);
         where.push(`(${searchable.map(c => `${quoteField(c.field)}::text ilike ${p}`).join(' or ')})`);
      }
   }
   for (const f of st.filters) {
      const col = cols.find(c => c.name === f.col);
      const op = OPS[f.op];
      if (!col || !op || !op.kinds.includes(col.kind)) continue;
      const q = quoteField(col.field);
      if (!op.needsValue) { where.push(`${q} ${op.sql}`); continue; }
      const v = (f.val ?? '').trim();
      if (f.op === 'contains') where.push(`${q}::text ilike ${bind(`%${likeEscape(v)}%`)}`);
      else if (col.kind === 'number') where.push(`${q} ${op.sql} ${bind(v.replace(',', '.'))}::numeric`);
      else if (col.kind === 'date') where.push(`${q} ${op.sql} ${bind(v)}::date`);
      else if (col.kind === 'timestamp') where.push(`${q} ${op.sql} ${bind(v)}::timestamptz`);
      else if (col.kind === 'boolean') where.push(`${q} ${op.sql} ${bind(/^(true|y|ya|1)$/i.test(v))}::boolean`);
      else where.push(`${q}::text ${op.sql} ${bind(v)}`);
   }
   return { sql: `select * from (${t.text}) rpx_q${where.length ? ` where ${where.join(' and ')}` : ''}`, params, bind };
}

/** Build the wrapped query. Returns SQL + parameters (developer binds first, then report state). */
export function buildQuery(ctx: Ctx, r: RegionDef, cols: Col[], st: IrState, limit: number | null, offset: number) {
   const { sql: base, params, bind } = filtered(ctx, r, cols, st);
   // a control break orders by its columns first, so each group's rows come together
   const order = grouping(cols, st).breaks.map(c => `${quoteField(c.field)} asc nulls last`);
   const sortCol = st.sort && cols.find(c => c.name === st.sort!.col && c.sortable);
   if (sortCol) order.push(`${quoteField(sortCol.field)} ${st.sort!.dir === 'desc' ? 'desc' : 'asc'} nulls last`);
   let sql = `${base}${order.length ? ` order by ${order.join(', ')}` : ''}`;
   if (limit !== null) sql += ` limit ${bind(limit)} offset ${bind(offset)}`;
   return { sql, params };
}

/**
 * The aggregates over every row the search and filters keep (not only the page shown), as text. With a control break
 * they are per group, for the groups given (each a list of break values, null for an empty one); without, one total.
 */
export function aggregateQuery(ctx: Ctx, r: RegionDef, cols: Col[], st: IrState, groups: (string | null)[][] | null) {
   const { sql: base, params, bind } = filtered(ctx, r, cols, st);
   const { breaks, aggs } = grouping(cols, st);
   const sel = aggs.map((a, i) => `(${AGGS[a.fn]!.sql(`q.${quoteField(a.c.field).slice(6)}`)})::text as a${i}`);
   if (!groups) return { sql: `select ${sel.join(', ')} from (${base}) q`, params };
   const keys = breaks.map(b => `q.${quoteField(b.field).slice(6)}`);
   const match = groups.map(g => `(${keys.map((k, i) => `${k}::text is not distinct from ${bind(g[i])}`).join(' and ')})`);
   return {
      sql: `select ${keys.map((k, i) => `${k}::text as b${i}`).join(', ')}, ${sel.join(', ')} from (${base}) q
            where ${match.join(' or ')} group by ${keys.join(', ')}`,
      params,
   };
}

/**
 * Apply the report's URL parameters (search, sort, filter add/remove, columns, page, open a saved report, reset) to its
 * state. `reports` are the saved reports this user can open (interactive reports only; a grid has none).
 */
export function applyParams(r: RegionDef, cols: Col[], st: IrState, q: Record<string, string | string[]>, reports?: SavedReport[]):
      { state: IrState; changed: boolean; problem: string | null } {
   let changed = false;
   let problem: string | null = null;
   const s: IrState = { ...st, filters: [...st.filters] };
   const all = (k: string): string[] => { const x = q[P(r, k)]; return x === undefined ? [] : Array.isArray(x) ? x : [x]; };
   const get = (k: string): string => all(k).at(-1) as string;  // undefined when absent (checked before use)
   // a report's saved settings, as a fresh state (first page); the primary report when none is given
   const fromReport = (rep: SavedReport | null): IrState => {
      if (!reports) return initial(r);
      const base = rep ?? reports.find(x => x.kind === 'primary') ?? null;
      return base ? { ...initial(r), ...base.settings, page: 1, report: rep ? rep.id : null } : initial(r);
   };
   if (get('rpt') !== undefined && reports) {
      const id = get('rpt');
      const rep = id ? reports.find(x => x.id === id && x.kind !== 'primary') : null;
      if (id && !rep) return { state: st, changed: false, problem: 'Laporan itu tidak ditemukan atau bukan untuk Anda.' };
      return { state: fromReport(rep ?? null), changed: true, problem };
   }
   if (get('reset') !== undefined) {
      const rep = reports && st.report ? reports.find(x => x.id === st.report) ?? null : null;
      return { state: fromReport(rep), changed: true, problem };
   }
   if (get('cols') !== undefined) {
      const visible = cols.filter(c => !c.hidden);
      if (get('cols') === 'all') { s.cols = null; changed = true; }
      else {
         const chosen = new Set(all('col'));
         const shown = visible.filter(c => chosen.has(c.name)).map(c => c.name);
         if (!shown.length) problem = 'Pilih minimal satu kolom untuk ditampilkan.';
         else { s.cols = shown.length === visible.length ? null : shown; changed = true; }
      }
   }
   if (get('brk') !== undefined) {
      const col = cols.find(c => c.name === get('brk') && !c.hidden);
      if (!col) problem = 'Kolom itu tidak dapat dipakai untuk mengelompokkan.';
      else if (s.breaks.includes(col.name)) problem = `Laporan sudah dikelompokkan per ${col.label}.`;
      else if (s.breaks.length >= MAX_BREAKS) problem = `Maksimal ${MAX_BREAKS} tingkat pengelompokan.`;
      else { s.breaks = [...s.breaks, col.name]; s.page = 1; changed = true; }
   }
   if (get('rb') !== undefined) {
      const i = Number(get('rb'));
      if (Number.isInteger(i) && i >= 0 && i < s.breaks.length) { s.breaks = s.breaks.filter((_, j) => j !== i); s.page = 1; changed = true; }
   }
   if (get('ag') !== undefined) {
      const col = cols.find(c => c.name === get('ag') && !c.hidden);
      const fn = AGGS[get('af') ?? ''];
      if (!col || !fn) problem = 'Pilih kolom dan fungsi agregat.';
      else if (!fn.kinds.includes(col.kind)) problem = `${fn.label} tidak dapat dihitung untuk kolom ${col.label}${col.kind === 'text' ? ' (bukan angka atau tanggal)' : ''}.`;
      else if (s.aggs.some(a => a.col === col.name && a.fn === get('af'))) problem = `${fn.label} ${col.label} sudah ditampilkan.`;
      else if (s.aggs.length >= MAX_AGGS) problem = `Maksimal ${MAX_AGGS} agregat.`;
      else { s.aggs = [...s.aggs, { col: col.name, fn: get('af')! }]; changed = true; }
   }
   if (get('ra') !== undefined) {
      const i = Number(get('ra'));
      if (Number.isInteger(i) && i >= 0 && i < s.aggs.length) { s.aggs = s.aggs.filter((_, j) => j !== i); changed = true; }
   }
   if (get('q') !== undefined) { s.q = get('q').slice(0, 200); s.page = 1; changed = true; }
   if (get('sort') !== undefined) {
      const col = cols.find(c => c.name === get('sort') && c.sortable && !c.hidden);
      s.sort = col ? { col: col.name, dir: get('dir') === 'desc' ? 'desc' : 'asc' } : null;
      s.page = 1; changed = true;
   }
   if (get('fc') !== undefined) {
      const col = cols.find(c => c.name === get('fc') && !c.hidden);
      const op = OPS[get('fo') ?? ''];
      let val = (get('fv') ?? '').trim();
      // dates may be typed the way they are shown (DD-MM-YYYY)
      const dmy = /^(\d{2})-(\d{2})-(\d{4})$/.exec(val);
      if (dmy && col && (col.kind === 'date' || col.kind === 'timestamp')) val = `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
      if (!col || !op || !op.kinds.includes(col.kind)) problem = 'Filter tidak dapat dipakai untuk kolom itu.';
      else if (op.needsValue && !val) problem = `Isi nilai filter untuk kolom ${col.label}.`;
      else if (op.needsValue && op.sql !== 'ilike' && !validValue(col.kind, val)) {
         problem = col.kind === 'number' ? `Nilai filter ${col.label} harus angka.` : col.kind === 'boolean' ? `Nilai filter ${col.label} harus ya/tidak.` : `Nilai filter ${col.label} harus tanggal (HH-BB-TTTT).`;
      } else if (s.filters.length >= 10) problem = 'Maksimal 10 filter.';
      else { s.filters.push({ col: col.name, op: get('fo')!, val: op.needsValue ? val.slice(0, 200) : null }); s.page = 1; changed = true; }
   }
   if (get('rf') !== undefined) {
      const i = Number(get('rf'));
      if (i === -1) s.q = '';
      else if (Number.isInteger(i) && i >= 0 && i < s.filters.length) s.filters.splice(i, 1);
      s.page = 1; changed = true;
   }
   if (get('p') !== undefined) { s.page = Math.max(1, Math.min(10000, Number.parseInt(get('p'), 10) || 1)); changed = true; }
   return { state: s, changed, problem };
}

export async function renderInteractiveReport(v: View, r: RegionDef): Promise<SafeHtml> {
   const { ctx, page, ev } = v;
   const c = ev.c;
   const desc = await inSavepoint(c, () => describe(c, ctx, r));
   if (!desc.ok) return alert('danger', 'Laporan gagal dimuat.', html`<p class="r-mono">${pgMessage(desc.error)}</p>`);
   const cols = desc.value;
   const reports = await listReports(ctx, r);
   const rights = await reportRights(ev, ctx, r);

   const applied = applyParams(r, cols, await irState(ctx, r, reports), v.rs.query ?? {}, reports);
   if (Object.keys(v.rs.query ?? {}).some(k => k.startsWith(`${r.staticId}__`))) v.rs.irParamsApplied = true;
   let st = applied.state;
   if (applied.changed) {
      ctx.session.state.set(stateKey(r), JSON.stringify(st));
      v.changes[stateKey(r)] = JSON.stringify(st);
   }
   const grp = grouping(cols, st);
   const breakNames = new Set(grp.breaks.map(b => b.name));
   // a break column is shown in its group's heading, not as a column
   const shown = shownCols(cols, st);
   const visible = grp.breaks.length && shown.some(c => !breakNames.has(c.name)) ? shown.filter(c => !breakNames.has(c.name)) : shown;

   const size = r.pageSize;
   const run = async (s: IrState) => {
      const { sql, params } = buildQuery(ctx, r, cols, s, size + 1, (s.page - 1) * size);
      return inSavepoint(c, () => c.query({ text: sql, values: params, rowMode: 'array' }));
   };
   // a problem found while applying a command survives the redirect to the clean URL (shown once)
   const msgKey = `__irmsg_${r.staticId}`;
   let problem = applied.problem;
   if (problem && v.rs.irParamsApplied) {
      ctx.session.state.set(msgKey, problem);
      v.changes[msgKey] = problem;
   } else if (!problem && ctx.session.state.get(msgKey)) {
      problem = ctx.session.state.get(msgKey)!;
      ctx.session.state.delete(msgKey);
      v.changes[msgKey] = null;
   }
   // what a change to the saved reports did (saved, renamed, ...), shown once after its redirect
   const okKey = okMessageKey(r);
   const done = ctx.session.state.get(okKey) ?? null;
   if (done) { ctx.session.state.delete(okKey); v.changes[okKey] = null; }
   let res = await run(st);
   if (!res.ok && st.filters.length) {
      // a saved filter that no longer fits the data (e.g. a column changed type): drop the filters, keep the report usable
      problem = `Filter tidak dapat diterapkan dan dilepas: ${pgMessage(res.error)}`;
      st = { ...st, filters: [], page: 1 };
      ctx.session.state.set(stateKey(r), JSON.stringify(st));
      v.changes[stateKey(r)] = JSON.stringify(st);
      res = await run(st);
   }
   if (!res.ok) return alert('danger', 'Laporan gagal dimuat.', html`<p class="r-mono">${pgMessage(res.error)}</p>`);

   const fieldIdx = new Map(res.value.fields.map((f, i) => [f.name, i]));
   const rows = res.value.rows.slice(0, size).map(arr => {
      const o: Record<string, string | null> = {};
      for (const col of cols) o[col.name] = toText(arr[fieldIdx.get(col.field)!]);
      return o;
   });
   const hasMore = res.value.rows.length > size;
   const keyOf = (arr: unknown[]) => grp.breaks.map(b => toText(arr[fieldIdx.get(b.field)!]));
   const keys = res.value.rows.map(keyOf);
   const sameKey = (a: (string | null)[] | undefined, b: (string | null)[] | undefined) => !!a && !!b && a.every((x, i) => x === b[i]);
   // aggregates: per group for the groups that end on this page, and the total on the last page
   const aggRows = new Map<string, (string | null)[]>();
   let totals: (string | null)[] | null = null;
   if (grp.aggs.length) {
      if (grp.breaks.length) {
         const ending = keys.slice(0, rows.length).filter((k, i) => !sameKey(k, keys[i + 1]));
         if (ending.length) {
            const q = aggregateQuery(ctx, r, cols, st, ending);
            const a = await inSavepoint(c, () => c.query({ text: q.sql, values: q.params, rowMode: 'array' }));
            if (a.ok) for (const x of a.value.rows as unknown[][]) aggRows.set(JSON.stringify(x.slice(0, grp.breaks.length)), x.slice(grp.breaks.length).map(toText));
            else problem = `Agregat tidak dapat dihitung: ${pgMessage(a.error)}`;
         }
      }
      if (!hasMore) {
         const q = aggregateQuery(ctx, r, cols, st, null);
         const a = await inSavepoint(c, () => c.query({ text: q.sql, values: q.params, rowMode: 'array' }));
         if (a.ok) totals = (a.value.rows[0] as unknown[]).map(toText);
         else problem = `Agregat tidak dapat dihitung: ${pgMessage(a.error)}`;
      }
   }
   const linkOk = new Map<string, boolean>();
   for (const col of visible) if (col.link) linkOk.set(col.name, await canOpen(v, col.link.page));

   const formId = `ir-${r.staticId}`, filterFormId = `ir-${r.staticId}-f`;
   const base = pageUrl(ctx, page.no);
   const url = (params: Record<string, string>) => pageUrl(ctx, page.no, {}, '', Object.fromEntries(Object.entries(params).map(([k, x]) => [P(r, k), x]))) + `#${r.staticId}`;
   v.extraForms.push(html`<form id="${formId}" method="get" action="${base}#${r.staticId}" data-ir-form="${r.staticId}"></form>
      <form id="${filterFormId}" method="get" action="${base}#${r.staticId}" data-ir-form="${r.staticId}"></form>`);

   const colLabel = (name: string) => cols.find(x => x.name === name)?.label ?? name;
   const Pr = (k: string) => P(r, k);
   const allVisible = cols.filter(col => !col.hidden);
   const shownSet = new Set(visible.map(col => col.name));
   const colChooser = columnPanel(r, allVisible, shownSet, base, Pr);
   const showReports = rights.savePrivate || rights.savePublic || rights.dev || reports.some(x => x.kind !== 'primary');
   const reportUi = showReports ? reportPanel(ctx, r, st, reports, rights, base, Pr) : null;
   v.extraForms.push(colChooser.forms);
   if (reportUi) v.extraForms.push(reportUi.forms);
   const current = st.report ? reports.find(x => x.id === st.report) ?? null : null;
   const chips: SafeHtml[] = [];
   if (current) chips.push(html`<span class="r-chip r-chip--report">${icon('save')} Laporan: ${current.name}</span>`);
   if (st.cols && visible.length < allVisible.length) {
      chips.push(html`<span class="r-chip">Kolom: ${visible.length} dari ${allVisible.length} <a href="${url({ cols: 'all' })}" data-ir-link data-ir-key="chips" aria-label="Tampilkan semua kolom">${icon('x')}</a></span>`);
   }
   grp.breaks.forEach(b => {
      const i = st.breaks.indexOf(b.name);
      chips.push(html`<span class="r-chip">Kelompok: ${b.label} <a href="${url({ rb: String(i) })}" data-ir-link data-ir-key="chips" aria-label="Hapus pengelompokan ${b.label}">${icon('x')}</a></span>`);
   });
   grp.aggs.forEach(a => {
      const i = st.aggs.findIndex(x => x.col === a.col && x.fn === a.fn);
      const text = `${AGGS[a.fn]!.label} ${a.c.label}`;
      chips.push(html`<span class="r-chip">${text} <a href="${url({ ra: String(i) })}" data-ir-link data-ir-key="chips" aria-label="Hapus ${text}">${icon('x')}</a></span>`);
   });
   if (st.q.trim()) chips.push(html`<span class="r-chip">Cari: “${st.q}” <a href="${url({ rf: '-1' })}" data-ir-link data-ir-key="chips" aria-label="Hapus pencarian ${st.q}">${icon('x')}</a></span>`);
   st.filters.forEach((f, i) => {
      const text = `${colLabel(f.col)} ${OPS[f.op]?.label ?? f.op}${f.val !== null ? ` ${f.val}` : ''}`;
      chips.push(html`<span class="r-chip">${text} <a href="${url({ rf: String(i) })}" data-ir-link data-ir-key="chips" aria-label="Hapus filter ${text}">${icon('x')}</a></span>`);
   });

   const filterable = visible;
   // Kelompok & total: one form to group by a column, one to add an aggregate
   const breakFormId = `ir-${r.staticId}-b`, aggFormId = `ir-${r.staticId}-a`;
   v.extraForms.push(html`<form id="${breakFormId}" method="get" action="${base}#${r.staticId}" data-ir-form="${r.staticId}" data-ir-focus="group"></form>
      <form id="${aggFormId}" method="get" action="${base}#${r.staticId}" data-ir-form="${r.staticId}" data-ir-focus="group"></form>`);
   const groupable = allVisible.filter(col => !breakNames.has(col.name));
   const aggregable = allVisible.filter(col => Object.values(AGGS).some(f => f.kinds.includes(col.kind)));
   const groupPanel = html`<details class="r-ir-filter">
        <summary class="r-btn" data-ir-key="group">${icon('list')} Kelompok &amp; total</summary>
        <div class="r-ir-filter__panel r-ir-panel">
          <fieldset class="r-fieldset r-ir-panel__part"><legend class="r-label">Kelompokkan baris (control break)</legend>
            <div class="r-field"><label class="r-label" for="${breakFormId}-c">Kelompokkan per</label>
              <select class="r-input" id="${breakFormId}-c" name="${P(r, 'brk')}" form="${breakFormId}"${grp.breaks.length >= MAX_BREAKS ? raw(' disabled') : ''}>${groupable.map(col => html`<option value="${col.name}">${col.label}</option>`)}</select></div>
            ${grp.breaks.length >= MAX_BREAKS ? html`<p class="r-ir-panel__note">Sudah ${MAX_BREAKS} tingkat; hapus satu lewat chip Kelompok untuk mengganti.</p>`
              : html`<button type="submit" class="r-btn r-btn--primary" form="${breakFormId}">Kelompokkan</button>`}
          </fieldset>
          <fieldset class="r-fieldset r-ir-panel__part"><legend class="r-label">Tambah agregat</legend>
            <div class="r-field"><label class="r-label" for="${aggFormId}-f">Fungsi</label>
              <select class="r-input" id="${aggFormId}-f" name="${P(r, 'af')}" form="${aggFormId}">${Object.entries(AGGS).map(([k, f]) => html`<option value="${k}">${f.label}</option>`)}</select></div>
            <div class="r-field"><label class="r-label" for="${aggFormId}-c">Hitung dari</label>
              <select class="r-input" id="${aggFormId}-c" name="${P(r, 'ag')}" form="${aggFormId}">${aggregable.map(col => html`<option value="${col.name}">${col.label}</option>`)}</select></div>
            <p class="r-ir-panel__note">Jumlah dan rata-rata untuk angka; minimum dan maksimum untuk angka dan tanggal; banyaknya untuk semua kolom.</p>
            <button type="submit" class="r-btn r-btn--primary" form="${aggFormId}">Hitung</button>
          </fieldset>
        </div>
      </details>`;
   const toolbar = html`<div class="r-ir-toolbar">
      <label class="r-search"><span class="r-sr-only">Cari di ${r.title ?? 'laporan'}</span>${icon('search')}
        <input class="r-input" type="search" name="${P(r, 'q')}" value="${st.q}" form="${formId}" placeholder="Cari…" data-ir-key="search"></label>
      <button type="submit" class="r-btn" form="${formId}">Cari</button>
      <details class="r-ir-filter">
        <summary class="r-btn">${icon('filter')} Filter</summary>
        <div class="r-ir-filter__panel">
          <div class="r-field"><label class="r-label" for="${filterFormId}-c">Kolom</label>
            <select class="r-input" id="${filterFormId}-c" name="${P(r, 'fc')}" form="${filterFormId}">${filterable.map(col => html`<option value="${col.name}">${col.label}</option>`)}</select></div>
          <div class="r-field"><label class="r-label" for="${filterFormId}-o">Operator</label>
            <select class="r-input" id="${filterFormId}-o" name="${P(r, 'fo')}" form="${filterFormId}">${Object.entries(OPS).map(([k, o]) => html`<option value="${k}">${o.label}</option>`)}</select></div>
          <div class="r-field"><label class="r-label" for="${filterFormId}-v">Nilai</label>
            <input class="r-input" id="${filterFormId}-v" name="${P(r, 'fv')}" form="${filterFormId}" placeholder="angka, teks, atau HH-BB-TTTT"></div>
          <button type="submit" class="r-btn r-btn--primary" form="${filterFormId}">Terapkan</button>
        </div>
      </details>
      ${colChooser.panel}
      ${groupPanel}
      ${reportUi ? reportUi.panel : ''}
      <div class="r-ir-toolbar__end">
        ${chips.length || st.sort ? html`<a class="r-btn r-btn--ghost" href="${url({ reset: '1' })}" data-ir-link title="${current ? `Kembali ke pengaturan laporan ${current.name}` : 'Kembali ke pengaturan laporan utama'}">Atur ulang</a>` : ''}
        <a class="r-btn r-btn--ghost" href="${downloadUrl(ctx, page.no, r, 'csv')}" download>${icon('download')} CSV</a>
        <a class="r-btn r-btn--ghost" href="${downloadUrl(ctx, page.no, r, 'xlsx')}" download>${icon('download')} Excel</a>
      </div>
   </div>
   ${problem ? html`<div class="r-ir-problem">${alert('warning', problem)}</div>` : ''}
   ${done ? html`<div class="r-ir-problem">${alert('success', done)}</div>` : ''}
   ${chips.length ? html`<div class="r-chips" aria-label="Filter aktif">${chips}</div>` : ''}`;

   const first = (st.page - 1) * size + 1;
   const last = first + rows.length - 1;
   const status = rows.length ? `Baris ${first}–${last}${hasMore ? '' : ` dari ${last}`}` : 'Tidak ada baris';
   if (!rows.length) {
      const filtered = !!(st.q.trim() || st.filters.length || st.page > 1);
      return html`${toolbar}<p class="r-sr-only" aria-live="polite" data-ir-status>${status}</p>
         <div class="r-empty">${icon('inbox')}<p class="r-empty__title">${filtered ? 'Tidak ada data yang cocok' : 'Belum ada data'}</p>
         <p>${r.emptyText ?? (filtered ? 'Ubah pencarian atau filter untuk melihat data lain.' : 'Data akan tampil di sini setelah ditambahkan.')}</p>
         ${filtered ? html`<a class="r-btn r-btn--sm" href="${url({ reset: '1' })}" data-ir-link>Hapus pencarian &amp; filter</a>` : ''}</div>`;
   }

   const head = visible.map(col => {
      const num = col.kind === 'number' ? raw(' class="r-num"') : html``;
      if (!col.sortable) return html`<th scope="col"${num}>${col.label}</th>`;
      const active = st.sort?.col === col.name;
      const nextDir = active && st.sort!.dir === 'asc' ? 'desc' : 'asc';
      const ariaSort = active ? raw(` aria-sort="${st.sort!.dir === 'asc' ? 'ascending' : 'descending'}"`) : html``;
      const ic = active ? icon(st.sort!.dir === 'asc' ? 'arrow-up' : 'arrow-down') : html``;
      return html`<th scope="col"${num}${ariaSort}><a class="r-sort" href="${url({ sort: col.name, dir: nextDir })}" data-ir-link data-ir-key="sort-${col.name}">${col.label}${ic}<span class="r-sr-only">, urutkan ${nextDir === 'asc' ? 'naik' : 'turun'}</span></a></th>`;
   });
   // an aggregate row: each column shows its aggregates with their names; the first cell names the row
   const aggRow = (label: string, vals: (string | null)[]) => html`<tr class="r-table__agg">${visible.map((col, ci) => {
      const lines = grp.aggs.flatMap((a, ai) => a.col === col.name
         ? [html`<span class="r-agg"><span class="r-agg__fn">${AGGS[a.fn]!.label}</span> ${aggValue(vals[ai] ?? null, a.fn, col)}</span>`] : []);
      const tag = ci === 0 ? 'th' : 'td';
      const cls = raw(` class="${col.kind === 'number' ? 'r-num ' : ''}r-table__agg-cell"`);
      const body = html`${ci === 0 ? html`<span class="r-agg__row">${label}</span>` : ''}${lines}`;
      return tag === 'th' ? html`<th scope="row"${cls}>${body}</th>` : html`<td${cls}>${body}</td>`;
   })}</tr>`;
   // one tbody per control-break group (a heading row naming the group, scope rowgroup); one tbody without a break
   const bodyRow = (row: Record<string, string | null>, i: number) => {
      const sub = grp.breaks.length && grp.aggs.length && !sameKey(keys[i], keys[i + 1]) ? aggRows.get(JSON.stringify(keys[i])) : undefined;
      return html`<tr>${visible.map(col => {
         const val = formatValue(row[col.name], col.format);
         const cell = col.link && linkOk.get(col.name) ? html`<a class="r-cell-link" href="${targetUrl(ctx, col.link, row)}"${dialogAttrs(ctx, col.link)}>${val}</a>` : html`${val}`;
         return html`<td${col.kind === 'number' ? raw(' class="r-num"') : ''}>${cell}</td>`;
      })}</tr>${sub ? aggRow('Subtotal', sub) : ''}`;
   };
   const bodies: SafeHtml[][] = [];
   rows.forEach((row, i) => {
      if (!grp.breaks.length) { (bodies[0] ??= []).push(bodyRow(row, i)); return; }
      if (!sameKey(keys[i], keys[i - 1])) {
         bodies.push([html`<tr class="r-table__break"><th scope="rowgroup" colspan="${visible.length}">${grp.breaks.map((b, j) => html`${j ? ' · ' : ''}${b.label}: ${row[b.name] === null ? '(kosong)' : formatValue(row[b.name], b.format)}`)}</th></tr>`]);
      }
      bodies.at(-1)!.push(bodyRow(row, i));
   });
   return html`${toolbar}
   <p class="r-sr-only" aria-live="polite" data-ir-status>${status}</p>
   <div class="r-table-wrap" tabindex="0" role="group" aria-label="Tabel ${r.title ?? r.staticId}">
     <table class="r-table">
       <caption class="r-sr-only">${r.title ?? r.staticId}</caption>
       <thead><tr>${head}</tr></thead>
       ${bodies.map(g => html`<tbody>${g}</tbody>`)}
       ${totals ? html`<tfoot>${aggRow('Total', totals)}</tfoot>` : ''}
     </table>
   </div>
   <div class="r-pagination">
     <span>${status}</span>
     <nav class="r-pagination__nav" aria-label="Halaman ${r.title ?? ''}">
       ${st.page > 1 ? html`<a class="r-btn r-btn--sm r-btn--icon" href="${url({ p: String(st.page - 1) })}" data-ir-link data-ir-key="prev" aria-label="Halaman sebelumnya">${icon('chevron-left')}</a>` : html`<span class="r-btn r-btn--sm r-btn--icon" aria-disabled="true">${icon('chevron-left')}</span>`}
       ${hasMore ? html`<a class="r-btn r-btn--sm r-btn--icon" href="${url({ p: String(st.page + 1) })}" data-ir-link data-ir-key="next" aria-label="Halaman berikutnya">${icon('chevron-right')}</a>` : html`<span class="r-btn r-btn--sm r-btn--icon" aria-disabled="true">${icon('chevron-right')}</span>`}
     </nav>
   </div>`;
}

const NUM = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 });
/** An aggregate as shown: a count is a whole number; an average keeps two decimals; the rest follow the column's format. */
function aggValue(v: string | null, fn: string, col: Col): string {
   if (v === null) return '–';
   if (fn === 'count') return INT.format(Number(v));
   if (fn === 'avg') return /^-?\d+(\.\d+)?$/.test(v) ? NUM.format(Number(v)) : v;
   if (col.kind === 'number') return formatValue(v, col.format === 'integer' && fn !== 'sum' ? 'integer' : col.format ?? 'number');
   return formatValue(v, col.format ?? (col.kind === 'date' ? 'date' : col.kind === 'timestamp' ? 'datetime' : null));
}
const INT = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 });
/** Display formatting only (sorting, filtering and downloads use the raw value). */
export function formatValue(v: string | null, format: string | null): string {
   if (v === null) return '';
   if ((format === 'number' || format === 'integer') && /^-?\d+(\.\d+)?$/.test(v)) return (format === 'number' ? NUM : INT).format(Number(v));
   if (format === 'date') { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v); if (m) return `${m[3]}-${m[2]}-${m[1]}`; }
   if (format === 'datetime') { const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}:\d{2})/.exec(v); if (m) return `${m[3]}-${m[2]}-${m[1]} ${m[4]}`; }
   return v;
}

export const okMessageKey = (r: RegionDef) => `__irok_${r.pageNo}_${r.staticId}`;

function downloadUrl(ctx: Ctx, pageNo: number, r: RegionDef, format: 'csv' | 'xlsx'): string {
   return `${pageUrl(ctx, pageNo)}/region/${encodeURIComponent(r.staticId)}/download?format=${format}`;
}

/** Rows for a download: the same search/filter/sort as on screen, all pages, up to max_download_rows. */
export async function downloadRows(c: pg.PoolClient, ctx: Ctx, r: RegionDef):
      Promise<{ cols: { name: string; label: string; numeric: boolean }[]; rows: (string | null)[][]; truncated: boolean }> {
   const cols = await describe(c, ctx, r);
   const st = await irState(ctx, r, await listReports(ctx, r));
   const { sql, params } = buildQuery(ctx, r, cols, st, r.maxDownloadRows + 1, 0);
   const res = await c.query({ text: sql, values: params, rowMode: 'array' });
   const visible = shownCols(cols, st);
   const idx = new Map(res.fields.map((f, i) => [f.name, i]));
   const rows = res.rows.slice(0, r.maxDownloadRows).map(arr => visible.map(col => toText(arr[idx.get(col.field)!])));
   return { cols: visible.map(col => ({ name: col.name, label: col.label, numeric: col.kind === 'number' })), rows, truncated: res.rows.length > r.maxDownloadRows };
}

