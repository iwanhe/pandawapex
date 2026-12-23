import type { FastifyInstance, FastifyRequest } from 'fastify';
import { attrIf, html, raw, type SafeHtml } from '../engine/html.ts';
import { HttpError } from '../engine/runtime.ts';
import { alert, icon } from '../engine/templates.ts';
import { exportSpec, specToYaml } from '../spec/export.ts';
import { SpecError, type AppSpec, type PageSpec } from '../spec/import.ts';
import type { DesignerContext } from './designer.ts';
import { lockHeldByOther, lockOf, lockPage, unlockPage, type PageLock } from './locks.ts';
import { setFlash, StaleVersion, takeFlash, type DevSession, type Flash } from './session.ts';
import { appUrl, runUrl, shell, specTermsHtml, time } from './views.ts';

// Page Designer, Tata letak (padanan Layout pane di APEX Page Designer).
// The page's regions drawn on the same 12-column grid the runtime uses (rows; col_span; new_row), with the items of
// each region inside it. A region or item is moved by dragging its handle and resized by dragging its right edge; the
// buttons on every box do the same one step at a time, for the keyboard and without JavaScript. Every change is saved
// at once through the builder's import, so it gets the same checks, version history, conflict check and page lock as
// any other Page Designer save.

type Json = Record<string, unknown>;
const MAX_SPAN = 12;

// ---------------------------------------------------------------- layout model

/** Top-level regions in rows, as the runtime lays them out; regions shown as tabs live inside their selector. */
interface Layout { rows: string[][]; spans: Map<string, number>; items: Map<string, string[]> }

const regionsOf = (page: PageSpec) => (page.regions ?? []) as unknown as Json[];

function tabChildren(page: PageSpec): Set<string> {
   return new Set(regionsOf(page).filter(r => r.type === 'region_selector' && (r.mode ?? 'tabs') === 'tabs')
      .flatMap(r => (r.regions as string[] | undefined) ?? []));
}

function layoutOf(page: PageSpec): Layout {
   const inTabs = tabChildren(page);
   const rows: string[][] = [];
   const spans = new Map<string, number>();
   const items = new Map<string, string[]>();
   for (const r of regionsOf(page)) {
      const sid = String(r.static_id);
      const its = (r.items ?? []) as Json[];
      if (its.length) items.set(sid, its.map(i => String(i.name)));
      for (const i of its) spans.set(`i:${i.name}`, Number(i.col_span ?? MAX_SPAN));
      if (inTabs.has(sid)) continue;
      spans.set(`r:${sid}`, Number(r.col_span ?? MAX_SPAN));
      if (r.new_row !== false || !rows.length) rows.push([]);
      rows[rows.length - 1].push(sid);
   }
   return { rows, spans, items };
}

/** Write a layout back into the page: order, new_row and col_span of regions; order and col_span of items. */
function applyLayout(page: PageSpec, l: Layout): void {
   const p = page as unknown as Json;
   const regions = regionsOf(page);
   const bySid = new Map(regions.map(r => [String(r.static_id), r]));
   const inTabs = tabChildren(page);
   const order = l.rows.flat();
   // regions shown as tabs keep their place in the list; the others take the new order
   let next = 0;
   p.regions = regions.map(r => (inTabs.has(String(r.static_id)) ? r : bySid.get(order[next++])!));
   for (const row of l.rows) {
      row.forEach((sid, i) => {
         const r = bySid.get(sid)!;
         if (i === 0) delete r.new_row; else r.new_row = false;
      });
   }
   for (const r of regions) {
      const sid = String(r.static_id);
      if (!inTabs.has(sid)) setSpan(r, l.spans.get(`r:${sid}`));
      const its = (r.items ?? []) as Json[];
      const want = l.items.get(sid);
      if (want) {
         const byName = new Map(its.map(i => [String(i.name), i]));
         r.items = want.map(n => byName.get(n)!);
      }
      for (const i of (r.items ?? []) as Json[]) setSpan(i, l.spans.get(`i:${i.name}`));
   }
}
function setSpan(o: Json, span: number | undefined): void {
   if (span === undefined) return;
   if (span === MAX_SPAN) delete o.col_span; else o.col_span = span;
}

const validSpan = (n: unknown) => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= MAX_SPAN;
const sameSet = (a: string[], b: string[]) => a.length === b.length && new Set(a).size === a.length && a.every(x => b.includes(x));

/** A layout sent by rpx.js after a drag: it must name exactly the components the page has. */
function parseLayout(text: string, cur: Layout): Layout | null {
   let raw0: unknown;
   try { raw0 = JSON.parse(text); } catch { return null; }
   const o = raw0 as { rows?: unknown; spans?: unknown; items?: unknown };
   if (!o || !Array.isArray(o.rows) || !o.rows.every(r => Array.isArray(r) && r.length && r.every(x => typeof x === 'string'))) return null;
   const rows = o.rows as string[][];
   if (!sameSet(rows.flat(), cur.rows.flat())) return null;
   const items = new Map(cur.items);
   if (o.items !== undefined) {
      if (typeof o.items !== 'object' || o.items === null) return null;
      for (const [sid, list] of Object.entries(o.items as Record<string, unknown>)) {
         const now = cur.items.get(sid);
         if (!now || !Array.isArray(list) || !sameSet(list as string[], now)) return null;
         items.set(sid, list as string[]);
      }
   }
   const spans = new Map(cur.spans);
   if (o.spans !== undefined) {
      if (typeof o.spans !== 'object' || o.spans === null) return null;
      for (const [k, v] of Object.entries(o.spans as Record<string, unknown>)) {
         if (!cur.spans.has(k) || !validSpan(v)) return null;
         spans.set(k, v as number);
      }
   }
   return { rows, spans, items };
}

/** One step from a button: "r:<sid>:prev|next|row|wider|narrower" or "i:<region sid>:<item>:prev|next|wider|narrower". */
function applyOp(l: Layout, op: string): string | null {
   const parts = op.split(':');
   if (parts[0] === 'r' && parts.length === 3) {
      const [, sid, what] = parts;
      const ri = l.rows.findIndex(r => r.includes(sid));
      if (ri < 0) return null;
      const row = l.rows[ri];
      const ci = row.indexOf(sid);
      switch (what) {
         case 'prev':
            if (ci > 0) [row[ci - 1], row[ci]] = [row[ci], row[ci - 1]];
            else if (ri > 0) { row.splice(ci, 1); l.rows[ri - 1].push(sid); }
            else return null;
            break;
         case 'next':
            if (ci < row.length - 1) [row[ci + 1], row[ci]] = [row[ci], row[ci + 1]];
            else if (ri < l.rows.length - 1) { row.splice(ci, 1); l.rows[ri + 1].unshift(sid); }
            else return null;
            break;
         case 'row':
            // the first of a row joins the row above; any other starts a new row with the ones after it
            if (ci === 0) { if (ri === 0) return null; l.rows[ri - 1].push(...row); row.length = 0; }
            else l.rows.splice(ri + 1, 0, row.splice(ci));
            break;
         case 'wider': case 'narrower': {
            const k = `r:${sid}`;
            const n = (l.spans.get(k) ?? MAX_SPAN) + (what === 'wider' ? 1 : -1);
            if (!validSpan(n)) return null;
            l.spans.set(k, n);
            break;
         }
         default: return null;
      }
      l.rows = l.rows.filter(r => r.length);
      return `r:${sid}`;
   }
   if (parts[0] === 'i' && parts.length === 4) {
      const [, sid, name, what] = parts;
      const list = l.items.get(sid);
      const at = list?.indexOf(name) ?? -1;
      if (!list || at < 0) return null;
      switch (what) {
         case 'prev': if (at === 0) return null; [list[at - 1], list[at]] = [list[at], list[at - 1]]; break;
         case 'next': if (at === list.length - 1) return null; [list[at + 1], list[at]] = [list[at], list[at + 1]]; break;
         case 'wider': case 'narrower': {
            const k = `i:${name}`;
            const n = (l.spans.get(k) ?? MAX_SPAN) + (what === 'wider' ? 1 : -1);
            if (!validSpan(n)) return null;
            l.spans.set(k, n);
            break;
         }
         default: return null;
      }
      return `i:${name}`;
   }
   return null;
}

// ---------------------------------------------------------------- views

const TYPE_LABEL: Record<string, string> = {
   static: 'Statis', form: 'Form', classic_report: 'Classic report', interactive_report: 'Interactive report', chart: 'Grafik',
   list: 'List', content_row: 'Content row', cards: 'Kartu', region_selector: 'Region selector', dynamic_content: 'Dynamic content',
   interactive_grid: 'Interactive grid', faceted_search: 'Faceted search',
};

/** Tabs between the property editor and the layout, and the page lock: shown at the top of both views. */
export function pageToolsHtml(dev: DevSession, base: string, lock: PageLock | null, active: 'designer' | 'layout'): SafeHtml {
   const tab = (href: string, label: string, on: boolean, ic: string) =>
      html`<a class="r-page-tabs__tab" href="${href}"${on ? raw(' aria-current="page"') : ''}>${icon(ic)} ${label}</a>`;
   const form = (action: string, body: SafeHtml) => html`<form method="post" action="${base}/lock" class="r-page-lock__form">
      <input type="hidden" name="__csrf" value="${dev.csrf}"><input type="hidden" name="action" value="${action}"><input type="hidden" name="return" value="${active}">${body}</form>`;
   const other = lockHeldByOther(lock, dev);
   let lockPart: SafeHtml;
   if (!lock) {
      lockPart = form('lock', html`<label class="r-label" for="lock-comment">Catatan kunci <span class="r-muted">(opsional)</span></label>
         <input class="r-input" id="lock-comment" name="comment" maxlength="200" autocomplete="off">
         <button type="submit" class="r-btn r-btn--sm">${icon('lock')} Kunci halaman</button>`);
   } else if (!other) {
      lockPart = html`<span class="r-badge r-badge--info">${icon('lock')} Dikunci Anda sejak ${time(lock.lockedAt)}${lock.comment ? html`: ${lock.comment}` : ''}</span>
         ${form('unlock', html`<button type="submit" class="r-btn r-btn--sm">${icon('lock-open')} Buka kunci</button>`)}`;
   } else {
      lockPart = dev.isAdmin ? form('unlock', html`<button type="submit" class="r-btn r-btn--sm r-btn--danger" data-confirm="Buka kunci milik ${lock.username}? Perubahan yang sedang ia kerjakan bisa bertabrakan dengan perubahan developer lain.">${icon('lock-open')} Buka kunci milik ${lock.username}</button>`) : html``;
   }
   const warning = other ? alert('warning', html`Halaman ini dikunci oleh ${lock!.username}`, html`<p>Sejak ${time(lock!.lockedAt)}${lock!.comment ? html`. Catatan: ${lock!.comment}` : ''}. Anda bisa melihat halaman ini, tetapi perubahan tidak bisa disimpan sampai kuncinya dibuka${dev.isAdmin ? ' (oleh pemiliknya, atau oleh Anda sebagai administrator)' : ` oleh ${lock!.username} atau administrator workspace`}.</p>`) : html``;
   return html`<div class="r-page-tools">
  <nav class="r-page-tabs" aria-label="Tampilan Page Designer">${tab(base, 'Properti', active === 'designer', 'list')}${tab(`${base}/layout`, 'Tata letak', active === 'layout', 'layout-grid')}</nav>
  <div class="r-page-lock">${lockPart}</div>
</div>${warning}`;
}

interface LayoutData {
   app: { alias: string; name: string }; page: PageSpec; version: string; lock: PageLock | null;
   /** the component whose button or drag caused this view: its control gets the focus back */
   focus: string | null; focusOp: string | null;
}

function layoutView(dev: DevSession, flash: Flash | null, d: LayoutData, problems: string[] = []): SafeHtml {
   const base = `${appUrl(d.app.alias)}/pages/${d.page.page}`;
   const edit = !lockHeldByOther(d.lock, dev);
   const l = layoutOf(d.page);
   const regions = regionsOf(d.page);
   const idx = new Map(regions.map((r, i) => [String(r.static_id), i]));
   const bySid = new Map(regions.map(r => [String(r.static_id), r]));
   const flat = l.rows.flat();

   // one button = one step; all of them submit the one form below (form attribute), so they work without JavaScript
   const btn = (op: string, label: string, content: SafeHtml | string, disabled: boolean, pressed?: boolean) =>
      html`<button type="submit" form="layout-op" name="op" value="${op}" class="r-btn r-btn--xs" aria-label="${label}"${pressed === undefined ? '' : raw(` aria-pressed="${pressed}"`)}${attrIf('disabled', disabled)}${attrIf('autofocus', !disabled && d.focusOp === op)}>${content}</button>`;
   const spanText = (n: number) => html`<span class="r-layout__span" data-layout-span>${n}/12</span>`;
   const grip = (label: string) => edit ? html`<span class="r-layout__grip" data-layout-grip aria-hidden="true" title="Seret untuk memindah ${label}">${icon('grip-vertical')}</span>` : '';
   const resize = (label: string) => edit ? html`<span class="r-layout__resize" data-layout-resize aria-hidden="true" title="Tarik untuk mengubah lebar ${label}"></span>` : '';

   const itemBox = (sid: string, it: Json, i: number, list: Json[]) => {
      const name = String(it.name);
      const n = l.spans.get(`i:${name}`) ?? MAX_SPAN;
      const hidden = it.type === 'hidden';
      const key = `i:${name}`;
      const ri = idx.get(sid)!;
      const label = `item ${name}`;
      return html`<div class="r-layout__box r-layout__box--item r-col-${n}" data-layout-box data-key="${key}" data-span="${n}"${hidden ? raw(' data-fixed') : ''}>
        <div class="r-layout__head">${grip(label)}<a class="r-layout__title" href="${base}?node=item:${ri}:${i}"${attrIf('autofocus', d.focus === key && !d.focusOp)}>${name}</a>
          <span class="r-muted">${String(it.type)}</span>${hidden ? html`<span class="r-muted">tidak tampil</span>` : spanText(n)}</div>
        ${edit ? html`<div class="r-layout__ops" role="group" aria-label="Tata letak ${label}">
          ${btn(`i:${sid}:${name}:prev`, `Pindahkan ${name} ke sebelumnya`, icon('arrow-left'), i === 0)}
          ${btn(`i:${sid}:${name}:next`, `Pindahkan ${name} ke sesudahnya`, icon('arrow-right'), i === list.length - 1)}
          ${hidden ? '' : html`${btn(`i:${sid}:${name}:narrower`, `Sempitkan ${name} (sekarang ${n} dari 12 kolom)`, '−', n <= 1)}
          ${btn(`i:${sid}:${name}:wider`, `Lebarkan ${name} (sekarang ${n} dari 12 kolom)`, '+', n >= MAX_SPAN)}`}</div>` : ''}
        ${hidden ? '' : resize(label)}</div>`;
   };

   const regionBox = (sid: string, ci: number) => {
      const r = bySid.get(sid)!;
      const n = l.spans.get(`r:${sid}`) ?? MAX_SPAN;
      const key = `r:${sid}`;
      const pos = flat.indexOf(sid);
      const title = String(r.title ?? sid);
      const label = `region ${title}`;
      const its = (r.items ?? []) as Json[];
      const tabs = r.type === 'region_selector' && (r.mode ?? 'tabs') === 'tabs' ? ((r.regions as string[] | undefined) ?? []) : [];
      return html`<div class="r-layout__box r-col-${n}" data-layout-box data-key="${key}" data-span="${n}">
        <div class="r-layout__head">${grip(label)}<a class="r-layout__title" href="${base}?node=region:${idx.get(sid)}"${attrIf('autofocus', d.focus === key && !d.focusOp)}>${title}</a>
          <span class="r-badge">${TYPE_LABEL[String(r.type)] ?? String(r.type)}</span>${spanText(n)}</div>
        ${edit ? html`<div class="r-layout__ops" role="group" aria-label="Tata letak ${label}">
          ${btn(`r:${sid}:prev`, `Pindahkan ${title} ke sebelumnya`, icon('arrow-left'), pos === 0)}
          ${btn(`r:${sid}:next`, `Pindahkan ${title} ke sesudahnya`, icon('arrow-right'), pos === flat.length - 1)}
          ${btn(`r:${sid}:narrower`, `Sempitkan ${title} (sekarang ${n} dari 12 kolom)`, '−', n <= 1)}
          ${btn(`r:${sid}:wider`, `Lebarkan ${title} (sekarang ${n} dari 12 kolom)`, '+', n >= MAX_SPAN)}
          ${btn(`r:${sid}:row`, `Mulai baris baru dengan ${title}`, 'Baris baru', pos === 0, ci === 0)}</div>` : ''}
        ${tabs.length ? html`<p class="r-help">Tab: ${tabs.map(t => String(bySid.get(t)?.title ?? t)).join(', ')}</p>` : ''}
        ${its.length ? html`<div class="r-form r-layout__items" data-layout-items="${sid}">${its.map((it, i) => itemBox(sid, it, i, its))}</div>` : ''}
        ${resize(label)}</div>`;
   };

   // drop places for a new row, between the rows (where the gap between them already is): only shown while dragging
   const gap = edit ? html`<div class="r-layout__gap" data-layout-gap title="Baris baru"></div>` : html`<div class="r-layout__gap"></div>`;
   const canvas = l.rows.length
      ? html`<div class="r-layout" data-layout${edit ? raw(' data-layout-edit') : ''}>${gap}${l.rows.map(row => {
         const used = row.reduce((n, sid) => n + (l.spans.get(`r:${sid}`) ?? MAX_SPAN), 0);
         const note = row.length > 1 && used > MAX_SPAN ? html`<p class="r-help r-col-12 r-layout__note">Baris ini memakai ${used} dari 12 kolom: region yang tidak muat turun ke bawah, di aplikasi juga begitu.</p>` : '';
         return html`<div class="r-row r-layout__row" data-layout-row>${row.map((sid, ci) => regionBox(sid, ci))}${note}</div>${gap}`;
      })}</div>`
      : html`<p class="r-empty">Halaman ini belum punya region. Tambahkan region di tab Properti.</p>`;
   const forms = edit ? html`<form id="layout-op" method="post" action="${base}/layout" hidden>
      <input type="hidden" name="__csrf" value="${dev.csrf}"><input type="hidden" name="version" value="${d.version}"></form>
    <form id="layout-save" method="post" action="${base}/layout" hidden data-layout-save>
      <input type="hidden" name="__csrf" value="${dev.csrf}"><input type="hidden" name="version" value="${d.version}">
      <input type="hidden" name="layout" value=""><input type="hidden" name="focus" value=""></form>` : html``;
   const body = html`<div class="r-builder-stack">${pageToolsHtml(dev, base, d.lock, 'layout')}
  ${problems.length ? alert('danger', 'Tata letak tidak dapat disimpan', html`<ul class="r-problems">${problems.map(p => html`<li>${p}</li>`)}</ul>${specTermsHtml()}`, raw(' tabindex="-1" data-error-summary')) : ''}
  <section class="r-region" aria-labelledby="layout-title">
    <div class="r-region__header"><h2 class="r-region__title" id="layout-title">Region dan item</h2></div>
    <div class="r-region__body">
      ${edit ? html`<p class="r-help" id="layout-help">Seret ${icon('grip-vertical')} untuk memindah region atau item, tarik tepi kanannya untuk mengubah lebar (12 kolom = selebar halaman). Dengan keyboard: pakai tombol di setiap kotak. Setiap perubahan langsung disimpan.</p>` : ''}
      ${canvas}${forms}
    </div>
  </section></div>`;
   const actions = html`<a class="r-btn r-btn--primary" href="${runUrl(dev.workspace, d.app.alias)}/${d.page.page}" target="_blank" rel="noopener">${icon('chevron-right')} Jalankan halaman</a>`;
   return shell({ dev, section: 'apps', title: `Tata letak halaman ${d.page.page}: ${d.page.name}`, flash, body, actions,
      crumbs: [{ label: 'Aplikasi', href: '/builder/apps' }, { label: d.app.name, href: appUrl(d.app.alias) }, { label: `Halaman ${d.page.page}`, href: base }] });
}

// ---------------------------------------------------------------- routes

export function registerLayout(app: FastifyInstance, ctx: DesignerContext): void {
   const { pool, send } = ctx;
   const params = (req: FastifyRequest) => req.params as { alias: string; page: string };

   async function load(s: DevSession, alias: string, no: string) {
      const a = await ctx.findApp(s, alias);
      const v = await pool.query('select spec_hash from rpx.applications where id = $1', [a.id]);
      const spec: AppSpec = await exportSpec(pool, s.workspace, a.alias);
      const page = /^\d+$/.test(no) ? spec.pages.find(x => x.page === Number(no)) : undefined;
      if (!page) throw new HttpError(404, 'Halaman tidak ditemukan', `Aplikasi ini tidak punya halaman ${no}.`);
      return { a, spec, page, version: String(v.rows[0].spec_hash), lock: await lockOf(pool, a.id, page.page) };
   }

   app.get('/builder/apps/:alias/pages/:page/layout', async (req, reply) => {
      const s = await ctx.dev(req, reply);
      if (!s) return reply;
      const { a, page, version, lock } = await load(s, params(req).alias, params(req).page);
      const q = req.query as Record<string, unknown>;
      const str = (x: unknown) => (typeof x === 'string' && x.length <= 200 ? x : null);
      return send(reply, layoutView(s, await takeFlash(pool, s), { app: a, page, version, lock, focus: str(q.focus), focusOp: str(q.op) }));
   });

   app.post('/builder/apps/:alias/pages/:page/layout', async (req, reply) => {
      const s = await ctx.dev(req, reply);
      if (!s) return reply;
      const { a, spec, page, version } = await load(s, params(req).alias, params(req).page);
      const b = req.body as Record<string, string>;
      const url = `${appUrl(a.alias)}/pages/${page.page}/layout`;
      const back = async (flash: Flash | null, query = '') => {
         if (flash) await setFlash(pool, s, flash);
         return reply.redirect(`${url}${query}`, 303);
      };
      if (b.version !== version) {
         return back({ kind: 'info', text: 'Aplikasi sudah diubah di tab lain atau oleh developer lain. Ini tata letak terbaru; ulangi perubahan Anda.' });
      }
      const cur = layoutOf(page);
      let next: Layout;
      let focus: string | null;
      const op = typeof b.op === 'string' ? b.op : '';
      if (op) {
         next = { rows: cur.rows.map(r => [...r]), spans: new Map(cur.spans), items: new Map([...cur.items].map(([k, v]) => [k, [...v]])) };
         focus = applyOp(next, op);
         if (!focus) return back(null);
      } else {
         const parsed = parseLayout(String(b.layout ?? ''), cur);
         if (!parsed) throw new HttpError(400, 'Tata letak tidak dikenal', 'Isi tata letak tidak cocok dengan halaman ini. Muat ulang halaman lalu ulangi.');
         next = parsed;
         focus = typeof b.focus === 'string' && cur.spans.has(b.focus) ? b.focus : null;
      }
      applyLayout(page, next);
      try {
         await ctx.importText(s, specToYaml(spec, { workspace: s.workspace, exportedBy: ctx.importedBy(s) }), { alias: a.alias, hash: version });
      } catch (e) {
         if (e instanceof StaleVersion) return back({ kind: 'info', text: 'Aplikasi sudah diubah developer lain. Ini tata letak terbaru; ulangi perubahan Anda.' });
         if (e instanceof SpecError) {
            const fresh = await load(s, a.alias, String(page.page));
            return send(reply, layoutView(s, null, { app: a, page: fresh.page, version: fresh.version, lock: fresh.lock, focus: null, focusOp: null }, e.problems), 422);
         }
         throw e;
      }
      const what = focus?.startsWith('i:') ? `item ${focus.slice(2)}` : `region ${String((regionsOf(page).find(r => `r:${r.static_id}` === focus)?.title) ?? focus?.slice(2) ?? '')}`;
      const q = op ? `?op=${encodeURIComponent(op)}` : focus ? `?focus=${encodeURIComponent(focus)}` : '';
      return back({ kind: 'success', text: `Tata letak disimpan (${what}).` }, q);
   });

   // ---------- page locks ----------
   app.post('/builder/apps/:alias/pages/:page/lock', async (req, reply) => {
      const s = await ctx.dev(req, reply);
      if (!s) return reply;
      const a = await ctx.findApp(s, params(req).alias);
      const no = params(req).page;
      const exists = /^\d+$/.test(no) && (await pool.query('select 1 from rpx.pages where app_id = $1 and page_no = $2', [a.id, Number(no)])).rowCount;
      if (!exists) throw new HttpError(404, 'Halaman tidak ditemukan', `Aplikasi ini tidak punya halaman ${no}.`);
      const b = req.body as Record<string, string>;
      const pageNo = Number(no);
      const target = `${appUrl(a.alias)}/pages/${pageNo}${b.return === 'layout' ? '/layout' : ''}`;
      let flash: Flash;
      if (b.action === 'lock') {
         const comment = String(b.comment ?? '').trim().slice(0, 200) || null;
         const l = await lockPage(pool, a.id, pageNo, s, comment);
         flash = lockHeldByOther(l, s)
            ? { kind: 'info', text: `Halaman ${pageNo} sudah lebih dulu dikunci oleh ${l.username}.` }
            : { kind: 'success', text: `Halaman ${pageNo} dikunci. Developer lain tidak bisa menyimpan perubahan pada halaman ini sampai Anda membuka kuncinya.` };
      } else if (b.action === 'unlock') {
         const was = await lockOf(pool, a.id, pageNo);
         const ok = was ? await unlockPage(pool, a.id, pageNo, s) : false;
         flash = !was ? { kind: 'info', text: `Halaman ${pageNo} tidak sedang dikunci.` }
            : ok ? { kind: 'success', text: lockHeldByOther(was, s) ? `Kunci milik ${was.username} pada halaman ${pageNo} dibuka.` : `Kunci halaman ${pageNo} dibuka.` }
            : { kind: 'danger', text: `Kunci halaman ${pageNo} milik ${was.username}; hanya ia atau administrator workspace yang bisa membukanya.` };
      } else {
         throw new HttpError(400, 'Aksi tidak dikenal', 'Muat ulang halaman lalu coba lagi.');
      }
      await setFlash(pool, s, flash);
      return reply.redirect(target, 303);
   });
}
