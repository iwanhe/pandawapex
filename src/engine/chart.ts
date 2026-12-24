import { toText } from './db.ts';
import { html, type SafeHtml } from './html.ts';
import type { RegionDef } from './model.ts';
import type { View } from './runtime.ts';
import { icon } from './templates.ts';
import { inSavepoint, pgMessage, runSql } from './usercode.ts';
import { T } from './ui-text.ts';

// Chart region: source.sql returns (label, value). Server-rendered SVG, no chart library and no script:
//  - bar: one series, horizontal bars in one hue, value printed at the end of each bar
//  - pie: a donut in the categorical palette, legend with value and share (identity is never colour alone)
// Both have a table view (details/summary) and a <title> per mark for the hover tooltip.
// Colours are CSS classes (r-chart-s1..s8 / r-chart-bar), not inline styles: the CSP allows no inline style.
//
// Paket C adds line, area and stacked_bar: source.sql returns the label (x) first, then one column per series (at most
// 8, in the fixed palette order; chart.series names them). One axis, from zero (line and area go below zero when a
// value does). The plot is an SVG stretched to the region's width (preserveAspectRatio none) with a fixed height of
// PLOT_H px, so vertical units are pixels: lines keep 2px and dots 8px through vector-effect, columns are a thick
// stroke. Axis labels are HTML around the plot (text in a stretched SVG would be squashed). Hover: each x position is
// a band with a <title> listing every series; the band tints under the pointer. Every chart has a table view.

const MAX_SLICES = 7;   // the 8th slot becomes "Lainnya"; never a generated 9th hue
const NUM = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 });
const INT = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 });

export interface Point { label: string; value: number; other?: boolean }

export const MAX_SERIES = 8;
const PLOT_H = 200;          // px; also the viewBox height, so 1 unit = 1px vertically
const PLOT_W = 1000;         // viewBox width; stretched to the region
const COMPACT = new Intl.NumberFormat('id-ID', { notation: 'compact', maximumFractionDigits: 1 });
type XyType = 'line' | 'area' | 'stacked_bar';
interface Series { name: string; values: (number | null)[] }

export async function renderChart(v: View, r: RegionDef): Promise<SafeHtml> {
   const c = v.ev.c;
   const res = await inSavepoint(c, () => runSql(c, v.ctx, r.source!));
   if (!res.ok) return html`<p class="r-error-text">${icon('circle-x')} ${T('Grafik gagal dimuat: %0', pgMessage(res.error))}</p>`;
   const cfg0 = r.chart!;
   if (cfg0.type === 'line' || cfg0.type === 'area' || cfg0.type === 'stacked_bar') {
      return xyFromRows(r, cfg0.type, res.value.fields.map(f => f.name), res.value.rows as unknown[][]);
   }
   const points: Point[] = res.value.rows
      .map(row => ({ label: toText(row[0]) ?? T('(kosong)'), value: Number(toText(row[1]) ?? 0) }))
      .filter(p => Number.isFinite(p.value));
   if (!points.length || points.every(p => p.value === 0)) {
      return html`<div class="r-empty"><p class="r-empty__title">${r.emptyText ?? T('Belum ada data.')}</p></div>`;
   }
   const cfg = r.chart!;
   const fmt = (n: number) => (cfg.format === 'integer' ? INT : NUM).format(n);
   return chartFigure(points, cfg.type === 'pie' ? 'pie' : 'bar', fmt, r.title ?? r.staticId, T('Label'), cfg.value_label ?? T('Nilai'));
}

/** A bar or pie chart with its table view; also used by the interactive report's summary view. */
export function chartFigure(points: Point[], type: 'bar' | 'pie', fmt: (n: number) => string, name: string, labelHead: string, valueHead: string): SafeHtml {
   const body = type === 'pie' ? pie(points, fmt, name) : bars(points, fmt, name);
   return html`<figure class="r-chart">${body}
      <details class="r-chart__table"><summary>${T('Tampilkan sebagai tabel')}</summary>
         <table class="r-table"><caption class="r-sr-only">${name}</caption>
            <thead><tr><th scope="col">${labelHead}</th><th scope="col" class="r-num">${valueHead}</th></tr></thead>
            <tbody>${points.map(p => html`<tr><td>${p.label}</td><td class="r-num">${fmt(p.value)}</td></tr>`)}</tbody>
         </table>
      </details>
   </figure>`;
}

function bars(points: Point[], fmt: (n: number) => string, name: string): SafeHtml {
   const max = Math.max(...points.map(p => p.value), 0);
   // negative values would need a centred baseline; clamp to zero and still print the real number
   const pct = (n: number) => (max > 0 ? Math.max(0, n) / max * 100 : 0);
   return html`<ul class="r-chart-bars" aria-label="${name}">
      ${points.map(p => html`<li class="r-chart-bars__row">
         <span class="r-chart-bars__label">${p.label}</span>
         <svg class="r-chart-bars__track" width="100%" height="12" aria-hidden="true" focusable="false">
            <rect class="r-chart-bar" x="0" y="0" height="12" rx="4" width="${pct(p.value).toFixed(2)}%"><title>${p.label}: ${fmt(p.value)}</title></rect>
         </svg>
         <span class="r-chart-bars__value">${fmt(p.value)}</span>
      </li>`)}
   </ul>`;
}

function pie(points: Point[], fmt: (n: number) => string, name: string): SafeHtml {
   let slices = points.filter(p => p.value > 0);
   if (slices.length > MAX_SLICES + 1) {
      const rest = slices.slice(MAX_SLICES).reduce((a, p) => a + p.value, 0);
      slices = [...slices.slice(0, MAX_SLICES), { label: T('Lainnya'), value: rest, other: true }];
   }
   const total = slices.reduce((a, p) => a + p.value, 0);
   const GAP = 0.8;   // ≈ 2px of surface between slices (pathLength 100 on a ~250px circumference)
   let at = 0;
   const arcs = slices.map((p, i) => {
      const share = p.value / total * 100;
      const len = slices.length > 1 ? Math.max(share - GAP, 0.01) : 100;
      const cls = p.other && i === MAX_SLICES ? 'r-chart-other' : `r-chart-s${i + 1}`;
      const arc = html`<circle class="${cls}" cx="60" cy="60" r="44" fill="none" stroke-width="22" pathLength="100"
         stroke-dasharray="${len.toFixed(3)} ${(100 - len).toFixed(3)}" stroke-dashoffset="${(-at).toFixed(3)}"><title>${p.label}: ${fmt(p.value)} (${Math.round(share)}%)</title></circle>`;
      at += share;
      return { arc, cls, p, share };
   });
   return html`<div class="r-chart-pie">
      <svg class="r-chart-pie__donut" viewBox="0 0 120 120" role="img" aria-label="${name}: ${slices.map(s => `${s.label} ${fmt(s.value)}`).join(', ')}">
         <g transform="rotate(-90 60 60)">${arcs.map(a => a.arc)}</g>
         <text x="60" y="58" text-anchor="middle" class="r-chart-pie__total">${fmt(total)}</text>
         <text x="60" y="72" text-anchor="middle" class="r-chart-pie__caption">total</text>
      </svg>
      <ul class="r-chart-legend">
         ${arcs.map(a => html`<li><svg width="10" height="10" aria-hidden="true" focusable="false"><rect class="${a.cls}" width="10" height="10" rx="2"/></svg>
            <span class="r-chart-legend__label">${a.p.label}</span>
            <span class="r-chart-legend__value">${fmt(a.p.value)} · ${Math.round(a.share)}%</span></li>`)}
      </ul>
   </div>`;
}

// ---------------------------------------------------------------- line, area, stacked bar

function xyFromRows(r: RegionDef, type: XyType, fields: string[], rows: unknown[][]): SafeHtml {
   const cfg = r.chart!;
   const named = new Map((cfg.series ?? []).map(x => [x.column.toUpperCase(), x.label]));
   // the series: the columns chart.series names, in that order; without it every column after the label
   const cols = cfg.series?.length
      ? cfg.series.map(x => fields.findIndex(f => f.toUpperCase() === x.column.toUpperCase()))
      : fields.map((_, i) => i).slice(1);
   const missing = (cfg.series ?? []).filter((_, i) => cols[i] < 0).map(x => x.column);
   if (missing.length) return html`<p class="r-error-text">${icon('circle-x')} ${T('Grafik gagal dimuat: %0', T('kolom seri %0 tidak ada di query', missing.join(', ')))}</p>`;
   if (!cols.length) return html`<p class="r-error-text">${icon('circle-x')} ${T('Grafik gagal dimuat: %0', T('query perlu kolom label lalu minimal satu kolom nilai'))}</p>`;
   if (cols.length > MAX_SERIES) return html`<p class="r-error-text">${icon('circle-x')} ${T('Grafik gagal dimuat: %0', T('paling banyak %0 seri; gabungkan sisanya menjadi "Lainnya" di query', MAX_SERIES))}</p>`;
   const num = (v: unknown) => { const n = v === null || v === undefined ? NaN : Number(toText(v)); return Number.isFinite(n) ? n : null; };
   const labels = rows.map(row => toText(row[0]) ?? T('(kosong)'));
   const series: Series[] = cols.map(i => ({ name: named.get(fields[i].toUpperCase()) ?? fields[i], values: rows.map(row => num(row[i])) }));
   if (!rows.length || series.every(x => x.values.every(n => n === null || n === 0))) {
      return html`<div class="r-empty"><p class="r-empty__title">${r.emptyText ?? T('Belum ada data.')}</p></div>`;
   }
   const fmt = (n: number) => (cfg.format === 'integer' ? INT : NUM).format(n);
   return xyFigure(type, labels, series, fmt, r.title ?? r.staticId, cfg.value_label ?? null, cfg.format === 'integer');
}

/** clean tick values from lo to hi (lo <= 0 <= hi when the data allows), about four steps */
export function niceTicks(lo: number, hi: number, integer = false): number[] {
   if (hi === lo) hi = lo + 1;
   const raw = (hi - lo) / 4;
   const mag = 10 ** Math.floor(Math.log10(raw));
   // whole numbers (format: integer) never get a tick between two of them
   const step = Math.max(integer ? 1 : 0, [1, 2, 2.5, 5, 10].map(m => m * mag).find(x => x >= raw)!);
   const start = Math.floor(lo / step) * step, end = Math.ceil(hi / step) * step;
   const ticks: number[] = [];
   for (let t = start; t <= end + step / 2; t += step) ticks.push(Math.round(t / step) * step);
   return ticks;
}

export function xyFigure(type: XyType, labels: string[], series: Series[], fmt: (n: number) => string, name: string, unit: string | null,
      integer = false): SafeHtml {
   const n = labels.length;
   const stacked = type === 'stacked_bar';
   // stacked columns grow from zero; a negative part would hide behind the others, so it counts as zero (the table keeps it)
   const tops = stacked ? labels.map((_, i) => series.reduce((a, x) => a + Math.max(0, x.values[i] ?? 0), 0)) : [];
   const all = stacked ? tops : series.flatMap(x => x.values.filter((v): v is number => v !== null));
   const ticks = niceTicks(Math.min(0, ...all), Math.max(0, ...all), integer);
   const lo = ticks[0], hi = ticks[ticks.length - 1];
   const y = (v: number) => +(PLOT_H - (v - lo) / (hi - lo) * PLOT_H).toFixed(2);
   const band = PLOT_W / n;
   const x = (i: number) => +((i + 0.5) * band).toFixed(2);
   const tickFmt = (v: number) => Math.abs(hi) >= 10000 || Math.abs(lo) >= 10000 ? COMPACT.format(v) : fmt(v);
   const cls = (k: number) => `r-chart-s${k + 1}`;

   const grid = ticks.map(t => html`<line class="${t === 0 ? 'r-chart-axis' : 'r-chart-grid'}" x1="0" x2="${PLOT_W}" y1="${y(t)}" y2="${y(t)}" vector-effect="non-scaling-stroke"/>`);
   // hover bands: one per x position, the whole height; the tooltip lists every series there
   const bands = labels.map((l, i) => html`<rect class="r-chart-hit" x="${(i * band).toFixed(2)}" y="0" width="${band.toFixed(2)}" height="${PLOT_H}"><title>${l}: ${series.map(s => `${s.name} ${s.values[i] === null ? '-' : fmt(s.values[i]!)}`).join(', ')}</title></rect>`);
   let marks: SafeHtml[];
   if (stacked) {
      const thin = n > 12 ? ' r-chart-col--thin' : '';
      marks = labels.map((_, i) => {
         let base = 0;
         return html`${series.map((s, k) => {
            const v = Math.max(0, s.values[i] ?? 0);
            if (v <= 0) return '';
            const y0 = y(base), y1 = y(base + v);
            base += v;
            // a 2px gap of surface above each part (vertical units are px)
            const top = Math.min(y0 - 0.5, y1 + (base < tops[i] ? 2 : 0));
            return html`<path class="r-chart-col${thin} ${cls(k)}" d="M${x(i)} ${y0}V${top.toFixed(2)}" vector-effect="non-scaling-stroke"/>`;
         })}`;
      });
   } else {
      const dots = n <= 12;
      marks = series.map((s, k) => {
         // a missing value breaks the line
         const parts: string[][] = [[]];
         s.values.forEach((v, i) => { if (v === null) parts.push([]); else parts[parts.length - 1].push(`${x(i)} ${y(v)}`); });
         const runs = parts.filter(p => p.length);
         const line = runs.map(p => `M${p.join('L')}`).join('');
         const area = type === 'area'
            ? runs.map(p => `M${p[0].split(' ')[0]} ${y(Math.max(lo, Math.min(0, hi)))}L${p.join('L')}L${p[p.length - 1].split(' ')[0]} ${y(Math.max(lo, Math.min(0, hi)))}Z`).join('')
            : '';
         const last = s.values.reduce<number>((a, v, i) => (v === null ? a : i), -1);
         const pts = dots ? s.values.map((v, i) => (v === null ? -1 : i)).filter(i => i >= 0) : last >= 0 ? [last] : [];
         return html`<g class="${cls(k)}">
            ${area ? html`<path class="r-chart-area" d="${area}"/>` : ''}
            <path class="r-chart-line" d="${line}" vector-effect="non-scaling-stroke"/>
            ${pts.map(i => html`<path class="r-chart-dot-ring" d="M${x(i)} ${y(s.values[i]!)}h0" vector-effect="non-scaling-stroke"/><path class="r-chart-dot" d="M${x(i)} ${y(s.values[i]!)}h0" vector-effect="non-scaling-stroke"/>`)}
         </g>`;
      });
   }
   // x labels: at most about 8; on a phone every other shown one when more than 4 are shown
   const step = Math.max(1, Math.ceil(n / 8));
   const thinOnPhone = Math.ceil(n / step) > 4;
   const xLabels = labels.map((l, i) => {
      const shown = i % step === 0;
      const odd = thinOnPhone && shown && (i / step) % 2 === 1;
      return html`<span class="r-chart-xy__tick${shown ? '' : ' r-chart-xy__tick--skip'}${odd ? ' r-chart-xy__tick--odd' : ''}">${shown ? l : ''}</span>`;
   });
   const keys = series.length > 1 ? html`<ul class="r-chart-keys">${series.map((s, k) => html`<li>
         <svg width="16" height="10" aria-hidden="true" focusable="false">${stacked
            ? html`<rect class="${cls(k)}" width="10" height="10" rx="2"/>`
            : html`<line class="r-chart-key-line ${cls(k)}" x1="1" x2="15" y1="5" y2="5"/>`}</svg>
         <span>${s.name}</span></li>`)}</ul>` : html``;
   const kind = { line: T('Grafik garis'), area: T('Grafik area'), stacked_bar: T('Grafik batang bertumpuk') }[type];
   const summary = T('%0 %1: %2 seri (%3), %4 titik dari %5 sampai %6. Angkanya ada di tabel.', kind, name, series.length,
      series.map(s => s.name).join(', '), n, labels[0], labels[n - 1]);
   return html`<figure class="r-chart">
      ${keys}
      <div class="r-chart-xy">
         ${unit ? html`<p class="r-chart-xy__unit">${unit}</p>` : ''}
         <div class="r-chart-xy__y" aria-hidden="true">${ticks.map(t => html`<span>${tickFmt(t)}</span>`)}</div>
         <div class="r-chart-xy__main">
            <svg class="r-chart-xy__plot" viewBox="0 0 ${PLOT_W} ${PLOT_H}" preserveAspectRatio="none" role="img" aria-label="${summary}">
               ${bands}${grid}<g class="r-chart-marks">${marks}</g>
            </svg>
            <div class="r-chart-xy__x" aria-hidden="true">${xLabels}</div>
         </div>
      </div>
      <details class="r-chart__table"><summary>${T('Tampilkan sebagai tabel')}</summary>
         <div class="r-table-wrap" tabindex="0" role="group" aria-label="${T('Tabel %0', name)}"><table class="r-table"><caption class="r-sr-only">${name}</caption>
            <thead><tr><th scope="col">${T('Label')}</th>${series.map(s => html`<th scope="col" class="r-num">${s.name}</th>`)}${stacked && series.length > 1 ? html`<th scope="col" class="r-num">${T('Total')}</th>` : ''}</tr></thead>
            <tbody>${labels.map((l, i) => html`<tr><th scope="row">${l}</th>${series.map(s => html`<td class="r-num">${s.values[i] === null ? '-' : fmt(s.values[i]!)}</td>`)}${stacked && series.length > 1 ? html`<td class="r-num">${fmt(series.reduce((a, s) => a + (s.values[i] ?? 0), 0))}</td>` : ''}</tr>`)}</tbody>
         </table></div>
      </details>
   </figure>`;
}
