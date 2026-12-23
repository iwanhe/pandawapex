import { attrIf, html, type SafeHtml } from './html.ts';
import { toText } from './db.ts';
import { facetCol, facetedSql, rangeSql, type FacetDef } from './facet-sql.ts';
import { formatValue, initial, stateKey } from './ir.ts';
import { lovOptions, numberFromId } from './items.ts';
import type { ItemDef, RegionDef } from './model.ts';
import { syncItems, inSavepoint, pgMessage, runSql } from './usercode.ts';
import { alert, icon } from './templates.ts';
import { pageUrl, type View } from './runtime.ts';
import { T } from './ui-text.ts';

// Faceted search (padanan Faceted Search APEX): a region of facets beside a report. Each facet keeps its value in
// session state under its own name, like a page item; the report's query was wrapped with the facets' conditions
// when the app was loaded (facet-sql.ts). Choosing a value is a GET with <region>__<FACET> parameters, applied
// once and redirected to the clean page URL, like the interactive report's commands; rpx.js reloads both regions.

const MAX_SELECTED = 50, MAX_TEXT = 200, MAX_LIST = 200;
const P = (r: RegionDef, k: string) => `${r.staticId}__${k}`;
const msgKey = (r: RegionDef) => `__fsmsg_${r.pageNo}_${r.staticId}`;
const formId = (r: RegionDef) => `fs-${r.staticId}`;
const NUM = /^-?\d+(\.\d+)?$/;

/** "13-12-2026" or "2026-12-13" as a real date (YYYY-MM-DD), else null */
function isoDate(v: string): string | null {
   const dmy = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(v);
   const ymd = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
   const [y, m, d] = dmy ? [dmy[3], dmy[2].padStart(2, '0'), dmy[1].padStart(2, '0')] : ymd ? [ymd[1], ymd[2], ymd[3]] : [];
   if (!y) return null;
   const dt = new Date(`${y}-${m}-${d}T00:00:00Z`);
   return !Number.isNaN(dt.getTime()) && dt.toISOString().slice(0, 10) === `${y}-${m}-${d}` ? `${y}-${m}-${d}` : null;
}
/** a typed range bound: the stored form, null when empty, or why it cannot be used */
function bound(f: FacetDef, raw: string): string | null | { problem: string } {
   const v = raw.trim();
   if (!v) return null;
   if (f.dataType === 'date') return isoDate(v) ?? { problem: T('%0: %1 bukan tanggal (HH-BB-TTTT).', f.label, v) };
   const n = numberFromId(v);
   return NUM.test(n) ? n : { problem: T('%0: %1 bukan angka.', f.label, v) };
}
const list = (q: Record<string, string | string[]>, k: string): string[] => {
   const x = q[k];
   return x === undefined ? [] : Array.isArray(x) ? x : [x];
};

/**
 * Apply the facet values sent with the page request (before any region is drawn, so the report and every facet's
 * counts see them). Returns nothing; the changes go to session state and to v.changes.
 */
export async function applyFacets(v: View, shown: Map<string, RegionDef>): Promise<void> {
   const q = (v.rs.query ?? {}) as Record<string, string | string[]>;
   let changed = false;
   for (const r of v.page.regions.filter(x => x.type === 'faceted_search' && shown.has(x.staticId))) {
      if (!Object.keys(q).some(k => k.startsWith(`${r.staticId}__`))) continue;
      v.rs.irParamsApplied = true;
      const next = new Map<string, string | null>();
      const problems: string[] = [];
      const clear = list(q, P(r, 'clear'))[0];
      if (clear !== undefined) {
         for (const f of r.facets) if (clear === '*' || clear === f.name) next.set(f.name, null);
      } else if (list(q, P(r, 'go')).length) {
         for (const f of r.facets) {
            const sent = list(q, P(r, f.name)).map(x => x.slice(0, MAX_TEXT));
            if (f.type === 'checkbox') {
               const vals = [...new Set(sent.filter(x => x !== '' && !x.includes(':')))].slice(0, MAX_SELECTED);
               next.set(f.name, vals.length ? vals.join(':') : null);
            } else if (f.type === 'radio' || f.type === 'search') {
               const val = (sent[0] ?? '').trim();
               next.set(f.name, val ? val : null);
            } else {
               // typed bounds win over a fixed choice; a fixed choice must be one of the ranges
               const from = f.manual ? bound(f, list(q, P(r, `${f.name}__from`))[0] ?? '') : null;
               const to = f.manual ? bound(f, list(q, P(r, `${f.name}__to`))[0] ?? '') : null;
               const bad = [from, to].find((x): x is { problem: string } => !!x && typeof x === 'object');
               if (bad) { problems.push(bad.problem); continue; }
               if (from !== null || to !== null) {
                  const a = from as string | null, b = to as string | null;
                  if (a !== null && b !== null && (f.dataType === 'date' ? a > b : Number(a) > Number(b))) {
                     problems.push(T('%0: nilai "dari" lebih besar dari "sampai".', f.label));
                     continue;
                  }
                  next.set(f.name, `${a ?? ''}|${b ?? ''}|i`);
               } else {
                  const choice = sent[0] ?? '';
                  next.set(f.name, f.ranges.some(x => `${x.from ?? ''}|${x.to ?? ''}` === choice) ? choice : null);
               }
            }
         }
      }
      for (const [name, val] of next) {
         if ((v.ctx.session.state.get(name) ?? null) === val) continue;
         if (val === null) v.ctx.session.state.delete(name); else v.ctx.session.state.set(name, val);
         v.changes[name] = val;
         changed = true;
      }
      if (problems.length) { v.ctx.session.state.set(msgKey(r), problems.join(' ')); v.changes[msgKey(r)] = problems.join(' '); }
      // the filtered report starts again at its first page
      const t = v.page.regions.find(x => x.staticId === r.filteredRegion);
      const stored = t?.type === 'interactive_report' ? v.ctx.session.state.get(stateKey(t)) : undefined;
      if (t && stored) {
         try {
            const st = { ...initial(t), ...JSON.parse(stored), page: 1 };
            v.ctx.session.state.set(stateKey(t), JSON.stringify(st));
            v.changes[stateKey(t)] = JSON.stringify(st);
         } catch { /* a broken state is replaced by the report itself */ }
      }
   }
   if (changed) await syncItems(v.ev.c, v.ctx);
}

interface Option { key: string; text: string; count: number; selected: boolean }

/** The facets region: every facet with its values and how many rows each would leave. */
export async function renderFacets(v: View, r: RegionDef): Promise<SafeHtml> {
   const { ctx, ev } = v;
   const c = ev.c;
   const target = v.page.regions.find(x => x.staticId === r.filteredRegion);
   if (!target || !r.facetBase) return alert('danger', T('Pencarian tidak dapat dipakai.'), html`<p>${T('Region yang disaring (%0) tidak ada di halaman ini.', r.filteredRegion ?? '-')}</p>`);
   const st = ctx.session.state;
   const base = pageUrl(ctx, v.page.no);
   const fid = formId(r);
   const link = (params: Record<string, string>) => pageUrl(ctx, v.page.no, {}, '', Object.fromEntries(Object.entries(params).map(([k, x]) => [P(r, k), x]))) + `#${r.staticId}`;
   v.extraForms.push(html`<form id="${fid}" method="get" action="${base}#${r.staticId}" data-facets="${r.staticId}" data-facets-target="${target.staticId}"></form>`);

   let problem = st.get(msgKey(r)) ?? null;
   if (problem && !v.rs.irParamsApplied) { st.delete(msgKey(r)); v.changes[msgKey(r)] = null; }
   if (v.rs.irParamsApplied) problem = null;   // shown after the redirect

   const total = await inSavepoint(c, () => runSql(c, ctx, `select count(*) from (${target.source}) rpx_t`));
   if (!total.ok) return alert('danger', T('Pencarian gagal dimuat.'), html`<p class="r-mono">${pgMessage(total.error)}</p>`);
   const count = Number(total.value.rows[0][0]);

   const parts: SafeHtml[] = [];
   for (const f of r.facets) {
      const value = st.get(f.name) ?? null;
      const id = `${fid}-${f.name.toLowerCase()}`;
      const clearLink = value !== null
         ? html`<a class="r-facet__clear" href="${link({ clear: f.name })}" data-facets-link aria-label="${T('Hapus pilihan %0', f.label)}">${T('Hapus||facet')}</a>` : html``;
      const help = f.help ? html`<p class="r-help" id="${id}-help">${f.help}</p>` : html``;
      if (f.type === 'search') {
         parts.push(html`<div class="r-facet">
            <div class="r-facet__head"><label class="r-facet__label" for="${id}">${f.label}</label>${clearLink}</div>${help}
            <input class="r-input" type="search" id="${id}" name="${P(r, f.name)}" form="${fid}" value="${value ?? ''}" maxlength="${MAX_TEXT}"${attrIf('aria-describedby', f.help ? `${id}-help` : null)}>
         </div>`);
         continue;
      }
      const others = facetedSql(r.facetBase, r.facets, f.name);
      if (f.type === 'range') {
         const res = f.ranges.length
            ? await inSavepoint(c, () => runSql(c, ctx, `select ${f.ranges.map(x => `count(*) filter (where ${rangeSql(f, x)})`).join(', ')} from (${others}) rpx_f`))
            : null;
         if (res && !res.ok) { parts.push(facetError(f, res.error)); continue; }
         const counts = res ? (res.value.rows[0] as unknown[]).map(Number) : [];
         const manual = value !== null && value.endsWith('|i') ? value.split('|') : null;
         const opts = f.ranges.map((x, i) => {
            const key = `${x.from ?? ''}|${x.to ?? ''}`;
            return { key, text: x.label, count: counts[i], selected: value === key };
         }).filter(o => o.count > 0 || o.selected);
         const fmt = (b: string) => f.dataType === 'date' ? formatValue(b, 'date') : formatValue(b, f.format === 'integer' ? 'integer' : 'number');
         parts.push(html`<fieldset class="r-facet" id="${id}"${attrIf('aria-describedby', f.help ? `${id}-help` : null)}>
            <legend class="r-facet__label">${f.label}</legend>${help}
            ${opts.length ? html`<div class="r-facet__options">${opts.map((o, i) => choice('radio', `${id}-${i}`, P(r, f.name), fid, o, `${f.name}`))}</div>`
               : f.ranges.length ? html`<p class="r-facet__none">${T('Tidak ada nilai.')}</p>` : html``}
            ${f.manual ? html`<div class="r-facet__range">
               <div class="r-field"><label class="r-label" for="${id}-from">${T('Dari')}</label>
                 <input class="r-input" id="${id}-from" name="${P(r, `${f.name}__from`)}" form="${fid}" value="${manual?.[0] ? fmt(manual[0]) : ''}"
                   ${f.dataType === 'date' ? html`placeholder="${T('HH-BB-TTTT')}"` : html`inputmode="decimal"`} data-facet-manual="${f.name}"></div>
               <div class="r-field"><label class="r-label" for="${id}-to">${T('Sampai')}</label>
                 <input class="r-input" id="${id}-to" name="${P(r, `${f.name}__to`)}" form="${fid}" value="${manual?.[1] ? fmt(manual[1]) : ''}"
                   ${f.dataType === 'date' ? html`placeholder="${T('HH-BB-TTTT')}"` : html`inputmode="decimal"`} data-facet-manual="${f.name}"></div>
            </div>` : html``}${clearLink}
         </fieldset>`);
         continue;
      }
      // checkbox / radio: the column's values with how many rows each leaves, given the other facets
      const col = facetCol(f.column!);
      const res = await inSavepoint(c, () => runSql(c, ctx,
         `select ${col}::text as k, count(*) as n from (${others}) rpx_f where ${col} is not null group by 1 order by ${f.order === 'count' ? '2 desc, 1' : '1'} limit ${MAX_LIST + 1}`));
      if (!res.ok) { parts.push(facetError(f, res.error)); continue; }
      const typeOid = await columnType(c, ctx, r.facetBase, f.column!);
      const display = await displays(v, f);
      const selected = new Set(value === null ? [] : f.type === 'checkbox' ? value.split(':') : [value]);
      const opts: Option[] = (res.value.rows as unknown[][]).slice(0, MAX_LIST).map(row => {
         const key = toText(row[0])!;
         return { key, text: display.get(key) ?? shownValue(key, typeOid, f.format), count: Number(row[1]), selected: selected.has(key) };
      }).filter(o => !o.key.includes(':') || f.type === 'radio');
      // a chosen value that no row has any more (other facets, or changed data) stays visible so it can be taken off
      for (const k of selected) if (!opts.some(o => o.key === k)) opts.unshift({ key: k, text: display.get(k) ?? shownValue(k, typeOid, f.format), count: 0, selected: true });
      if (display.size && f.order === 'label') opts.sort((a, b) => a.text.localeCompare(b.text, 'id'));
      const first = opts.slice(0, f.maxValues), rest = opts.slice(f.maxValues);
      // the chosen values are always among the first ones shown
      for (const o of rest.filter(x => x.selected)) { first.push(o); rest.splice(rest.indexOf(o), 1); }
      const type = f.type === 'checkbox' ? 'checkbox' : 'radio';
      const item = (o: Option, i: number) => choice(type, `${id}-${i}`, P(r, f.name), fid, o, f.name);
      parts.push(html`<fieldset class="r-facet" id="${id}"${attrIf('aria-describedby', f.help ? `${id}-help` : null)}>
         <legend class="r-facet__label">${f.label}</legend>${help}
         ${opts.length ? html`<div class="r-facet__options">${first.map(item)}
            ${rest.length ? html`<details class="r-facet__more"><summary>${T('Tampilkan %0 lainnya', rest.length)}</summary>${rest.map((o, i) => item(o, first.length + i))}</details>` : ''}
            ${res.value.rows.length > MAX_LIST ? html`<p class="r-facet__none">${T('Hanya %0 nilai pertama yang ditampilkan.', MAX_LIST)}</p>` : ''}
         </div>` : html`<p class="r-facet__none">${T('Tidak ada nilai.')}</p>`}${clearLink}
      </fieldset>`);
   }
   const any = r.facets.some(f => st.has(f.name));
   return html`<div class="r-facets">
      <div class="r-facets__head">
        <p class="r-facets__total" data-facets-status>${T(count === 1 ? '%0 hasil||1' : '%0 hasil', count.toLocaleString('id-ID'))}</p>
        ${any ? html`<a class="r-facet__clear" href="${link({ clear: '*' })}" data-facets-link>${T('Hapus semua')}</a>` : ''}
      </div>
      ${problem ? alert('danger', T('Pilihan tidak dapat dipakai.'), html`<p>${problem}</p>`) : ''}
      <input type="hidden" name="${P(r, 'go')}" value="1" form="${fid}">
      ${parts}
      <button type="submit" class="r-btn r-facets__apply" form="${fid}">${icon('search')} Terapkan</button>
   </div>`;
}

function choice(type: 'checkbox' | 'radio', id: string, name: string, fid: string, o: Option, facet: string): SafeHtml {
   return html`<label class="r-choice r-facet__option" for="${id}">
      <input type="${type}" id="${id}" name="${name}" value="${o.key}" form="${fid}"${attrIf('checked', o.selected)} data-facet="${facet}">
      <span class="r-facet__text">${o.text}</span>
      <span class="r-facet__count">${o.count.toLocaleString('id-ID')}<span class="r-sr-only"> ${T('baris')}</span></span>
   </label>`;
}

function facetError(f: FacetDef, e: Error): SafeHtml {
   return html`<div class="r-facet">${alert('danger', T('%0 tidak dapat dimuat.', f.label), html`<p class="r-mono">${pgMessage(e)}</p>`)}</div>`;
}

/** the type of a column of the query (to show dates and numbers the way they are read) */
async function columnType(c: View['ev']['c'], ctx: View['ctx'], source: string, column: string): Promise<number | null> {
   const r = await inSavepoint(c, () => runSql(c, ctx, `select ${facetCol(column)} from (${source}) rpx_f limit 0`));
   return r.ok ? r.value.fields[0]?.dataTypeID ?? null : null;
}
const NUMERIC = new Set([20, 21, 23, 26, 700, 701, 1700]);
function shownValue(k: string, oid: number | null, format: string | null): string {
   if (format) return formatValue(k, format);
   if (oid === 16) return k === 'true' ? T('Ya') : k === 'false' ? T('Tidak') : k;
   if (oid === 1082) return formatValue(k, 'date');
   if (oid !== null && NUMERIC.has(oid)) return formatValue(k, 'number');
   return k;
}
/** return value -> display value from the facet's list of values, if it has one */
async function displays(v: View, f: FacetDef): Promise<Map<string, string>> {
   if (!f.lov) return new Map();
   const opts = await lovOptions(v.ev.c, v.ctx, { lov: f.lov } as unknown as ItemDef);
   return opts instanceof Error ? new Map() : new Map(opts.map(o => [o.ret, o.display]));
}
