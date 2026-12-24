import type pg from 'pg';
import { sign, verify } from './checksum.ts';
import { quoteIdent, toText } from './db.ts';
import { html, raw, type SafeHtml } from './html.ts';
import type { DisplayDef, RegionDef } from './model.ts';
import { appBase, canOpen, dialogAttrs, pageUrl, pagination, rowSubstitute, targetUrl, type View } from './runtime.ts';
import { alert, hasIcon, icon } from './templates.ts';
import { inSavepoint, pgMessage, runSql, substitute, values, type Ctx } from './usercode.ts';
import { splitValues } from './items.ts';
import { T } from './ui-text.ts';

// List, content row and cards regions: a collection of entries, each made of the same few parts.
//
//  list         compact rows, the whole row is one link (navigation, shortcuts)
//  content_row  rows with an avatar, title, description, meta and badge; the title is the link
//  cards        a grid of cards with the same parts plus a body; the title is the link and covers the card
//
// From SQL, every part is a text template with #COLUMN# taken from the row (always escaped, never HTML).
// A list may instead carry fixed entries, each with its own authorization and condition.
// Links to pages the user may not open are left out: the row stays, as plain text (an entry of a fixed list is dropped,
// like a menu entry).
//
// Cards and content rows may also show an image from a bytea column (served by collectionImage, only for rows the
// region's query returns, with a key signed for the session) and up to three action buttons per entry. Any of the three
// from SQL may offer a search box over chosen columns; the search is kept in session state per page and region.
//
// A content row may carry a selection (display.selection): a box per row whose value is the row's key. The boxes are
// the hidden page item named there (several keys joined with ':'), posted with the page like any item. Only the rows
// on the shown page have boxes, so a submit keeps the ticks of that page. The keys are checked against the region's
// query when the page is submitted (selectionProblem): a key the query does not return is refused.

interface Action { label: string; href: string; dialog?: SafeHtml; icon?: string; style?: string }
interface Entry {
   title: string; subtitle?: string; body?: string; badge?: string; meta?: string;
   icon?: string; initials?: string; href?: string; dialog?: SafeHtml;
   image?: { src: string; alt: string }; actions?: Action[];
   /** content row with display.selection: the row's key (no key = no box) */
   key?: string;
}
/** content row selection as rendered: the hidden item, one row or several, and the keys stored for it */
interface Selection { item: string; multiple: boolean; chosen: Set<string> }

const P = (r: RegionDef, k: string) => `${r.staticId}__${k}`;
const searchKey = (r: RegionDef) => `__cs|${r.pageNo}|${r.staticId}`;
const MAX_SEARCH = 200;
const likeEscape = (s: string) => s.replace(/[\\%_]/g, m => `\\${m}`);
const imageMsg = (r: RegionDef, key: string) => `img|${r.pageNo}|${r.staticId}|${key}`;

/** the query's column names as PostgreSQL returns them, by upper-case name */
async function fieldNames(c: pg.PoolClient, ctx: Ctx, sql: string): Promise<Map<string, string>> {
   const res = await runSql(c, ctx, sql, [], s => `select * from (${s}) rpx_q limit 0`);
   return new Map(res.fields.map(f => [f.name.toUpperCase(), f.name]));
}

/** a search command from the address bar (`<region>__q`, `<region>__reset`): kept in session state, then a clean URL */
function applySearch(v: View, r: RegionDef): string {
   const q = v.rs.query ?? {};
   const key = searchKey(r);
   if (P(r, 'q') in q || P(r, 'reset') in q) {
      const text = P(r, 'reset') in q ? '' : String(q[P(r, 'q')] ?? '').trim().slice(0, MAX_SEARCH);
      if (text) v.ctx.session.state.set(key, text); else v.ctx.session.state.delete(key);
      v.changes[key] = text || null;
      v.rs.irParamsApplied = true;
   }
   return v.ctx.session.state.get(key) ?? '';
}

export async function renderCollection(v: View, r: RegionDef): Promise<SafeHtml> {
   if (r.type === 'list' && r.entries.length) return entriesHtml(v, r, await fixedEntries(v, r), 1, false, null);
   const { ctx, rs } = v;
   const c = v.ev.c;
   const d = r.display!;
   const selection = await selectionOf(v, r);
   const search = d.search?.length ? applySearch(v, r) : null;
   const pageNo = Math.max(1, Number.parseInt(rs.query?.[`p_${r.staticId}`] ?? '1', 10) || 1);
   const size = r.pageSize;
   const sql = r.source ?? 'select 1';
   const res = await inSavepoint(c, async () => {
      let where = '';
      const extra: unknown[] = [];
      if (search) {
         const names = await fieldNames(c, ctx, sql);
         const cols = d.search!.map(n => names.get(n.toUpperCase())).filter((n): n is string => !!n);
         if (cols.length) { extra.push(`%${likeEscape(search)}%`); where = cols.map(n => `rpx_q.${quoteIdent(n)}::text ilike $X`).join(' or '); }
      }
      return runSql(c, ctx, sql, [...extra, size + 1, (pageNo - 1) * size], (s, n) => {
         const k = n + extra.length;
         return `select * from (${s}) rpx_q${where ? ` where ${where.replaceAll('$X', `$${n}`)}` : ''} limit $${k} offset $${k + 1}`;
      });
   });
   if (!res.ok) return alert('danger', T('Data gagal dimuat.'), html`<p class="r-mono">${pgMessage(res.error)}</p>`);
   const fields = res.value.fields.map(f => f.name.toUpperCase());
   if (selection && !fields.includes(d.selection!.key.toUpperCase())) {
      return alert('danger', T('Data gagal dimuat.'), html`<p>${T('Kolom kunci pilihan %0 tidak ada di query region ini.', d.selection!.key)}</p>`);
   }
   // a bytea value is not text: whether the row has an image is read from the raw value
   const imgAt = d.image && r.type !== 'list' ? fields.indexOf(d.image.column.toUpperCase()) : -1;
   const hasImage: boolean[] = [];
   const rows = res.value.rows.slice(0, size).map(arr => {
      const o: Record<string, string | null> = {};
      fields.forEach((f, i) => { o[f] = toText(arr[i]); });
      const raw = imgAt >= 0 ? arr[imgAt] : null;
      hasImage.push(Buffer.isBuffer(raw) ? raw.length > 0 : typeof raw === 'string' && raw !== '');
      return o;
   });
   const vals = values(ctx);
   // app items first, then the row: a value read from the table is never itself read as &ITEM.
   const text = (tpl: string | undefined, row: Record<string, string | null>) =>
      tpl === undefined ? undefined : rowSubstitute(substitute(tpl, vals, false), row).trim() || undefined;
   const linkOk = d.link ? await canOpen(v, d.link.page) : false;
   // actions the user may use: authorized, and pointing to a page they may open
   const actions: NonNullable<DisplayDef['actions']> = [];
   for (const a of r.type === 'list' ? [] : d.actions ?? []) {
      if ((await v.ev.allows(a)) && (await canOpen(v, a.link.page))) actions.push(a);
   }
   const img = r.type !== 'list' ? d.image : undefined;
   const imgBase = `${appBase(ctx.app)}/${v.page.no}/region/${encodeURIComponent(r.staticId)}/image`;
   const entries = rows.map((row, i): Entry => {
      const key = img ? row[img.key.toUpperCase()] : null;
      const shown = img && key !== null && key !== undefined && hasImage[i];
      return {
         title: text(d.title, row) ?? '', subtitle: text(d.subtitle, row), body: text(d.body, row), badge: text(d.badge, row),
         meta: text(d.meta, row), icon: text(d.icon, row), initials: text(d.initials, row),
         href: d.link && linkOk ? targetUrl(ctx, d.link, row) : undefined,
         dialog: d.link && linkOk ? dialogAttrs(ctx, d.link) : undefined,
         image: shown ? {
            src: `${imgBase}?k=${encodeURIComponent(key!)}&s=${sign(ctx.secret, ctx.session.salt, imageMsg(r, key!))}`,
            alt: text(img!.alt, row) ?? '',
         } : undefined,
         actions: actions.map(a => ({
            label: text(a.label, row) ?? a.label, href: targetUrl(ctx, a.link, row), dialog: dialogAttrs(ctx, a.link),
            icon: a.icon, style: a.style,
         })),
         key: selection ? row[d.selection!.key.toUpperCase()] ?? undefined : undefined,
      };
   });
   return entriesHtml(v, r, entries, pageNo, rows.length < res.value.rows.length, search, selection);
}

/** The selection of a content row, when it has one and its item may be shown; the item then counts as rendered. */
async function selectionOf(v: View, r: RegionDef): Promise<Selection | null> {
   const sel = r.type === 'content_row' ? r.display?.selection : undefined;
   const it = sel ? v.page.items.find(i => i.selectionOf === r.staticId) : undefined;
   if (!sel || !it || !(await v.ev.allows(it))) return null;
   v.rendered.items.add(it.name);
   return { item: it.name, multiple: sel.multiple !== false, chosen: new Set(splitValues(v.ctx.session.state.get(it.name) ?? null)) };
}

/**
 * A submitted selection, checked against the region's query (run as the workspace role): every key must be a row the
 * query returns, and a single selection holds one key. Returns the error text, or null.
 */
export async function selectionProblem(c: pg.PoolClient, ctx: Ctx, r: RegionDef, value: string | null): Promise<string | null> {
   const keys = splitValues(value);
   const sel = r.display?.selection;
   if (!keys.length || !sel) return null;
   if (sel.multiple === false && keys.length > 1) return T('Pilih satu baris saja di %0.', r.title ?? r.staticId);
   const res = await inSavepoint(c, async () => {
      const names = await fieldNames(c, ctx, r.source ?? 'select 1');
      const k = names.get(sel.key.toUpperCase());
      if (!k) throw new Error(T('Kolom kunci pilihan %0 tidak ada di query region ini.', sel.key));
      return runSql(c, ctx, r.source ?? 'select 1', [keys], (s, n) =>
         `select distinct rpx_q.${quoteIdent(k)}::text from (${s}) rpx_q where rpx_q.${quoteIdent(k)}::text = any($${n}::text[])`);
   });
   if (!res.ok) return T('Pilihan di %0 gagal diperiksa (%1).', r.title ?? r.staticId, pgMessage(res.error));
   const found = new Set(res.value.rows.map(row => (row as unknown[])[0] as string));
   return keys.every(x => found.has(x)) ? null : T('Pilihan di %0 tidak dapat dipakai: ada baris yang tidak ada lagi. Muat ulang halaman lalu pilih lagi.', r.title ?? r.staticId);
}

/** The search box above a collection with display.search (a GET form after the page's form; forms cannot nest). */
function searchBar(v: View, r: RegionDef, q: string, count: number): SafeHtml {
   const formId = `col-${r.staticId}-q`;
   const base = pageUrl(v.ctx, v.page.no);
   v.extraForms.push(html`<form id="${formId}" method="get" action="${base}#${r.staticId}"></form>`);
   const title = r.title ?? r.staticId;
   const reset = pageUrl(v.ctx, v.page.no, {}, '', { [P(r, 'reset')]: '1' }) + `#${r.staticId}`;
   return html`<div class="r-ir-toolbar r-collection__toolbar">
      <label class="r-search"><span class="r-sr-only">${T('Cari di %0', title)}</span>${icon('search')}
        <input class="r-input" type="search" name="${P(r, 'q')}" value="${q}" form="${formId}" maxlength="${MAX_SEARCH}" placeholder="${T('Cari…')}"></label>
      <button type="submit" class="r-btn" form="${formId}">${T('Cari')}</button>
      ${q ? html`<a class="r-btn r-btn--ghost" href="${reset}">${T('Atur ulang')}</a>` : ''}
      ${q ? html`<p class="r-collection__status" role="status">${count ? T('Hasil pencarian "%0"', q) : T('Tidak ada yang cocok dengan "%0"', q)}</p>` : ''}
   </div>`;
}

/**
 * The image of one entry: the region's query run again as the workspace role, for the row with that key. The key must
 * carry the session's signature, so only images of rows this session was shown can be asked for.
 */
export async function collectionImage(c: pg.PoolClient, ctx: Ctx, r: RegionDef, key: string, sig: string | undefined):
      Promise<{ data: Buffer; mime: string } | null> {
   const img = r.display?.image;
   if (!img || r.type === 'list' || !verify(ctx.secret, ctx.session.salt, imageMsg(r, key), sig)) return null;
   const sql = r.source ?? 'select 1';
   const names = await fieldNames(c, ctx, sql);
   const col = names.get(img.column.toUpperCase());
   const k = names.get(img.key.toUpperCase());
   const mimeCol = img.mime_column ? names.get(img.mime_column.toUpperCase()) : undefined;
   if (!col || !k) return null;
   const res = await runSql(c, ctx, sql, [key], (s, n) =>
      `select rpx_q.${quoteIdent(col)}, ${mimeCol ? `rpx_q.${quoteIdent(mimeCol)}::text` : 'null::text'} from (${s}) rpx_q where rpx_q.${quoteIdent(k)}::text = $${n} limit 1`);
   const row = res.rows[0] as unknown[] | undefined;
   if (!row || !Buffer.isBuffer(row[0])) return null;
   const data = row[0] as Buffer;
   const mime = imageType(data, typeof row[1] === 'string' ? row[1] : null);
   return mime ? { data, mime } : null;
}

/** image/png, jpeg, gif, webp or avif, from the stored type when it agrees with the bytes; never SVG (it can carry script) */
export function imageType(data: Buffer, stored: string | null): string | null {
   const sniffed =
      data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ? 'image/png'
      : data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff ? 'image/jpeg'
      : data.subarray(0, 4).toString('latin1') === 'GIF8' ? 'image/gif'
      : data.subarray(0, 4).toString('latin1') === 'RIFF' && data.subarray(8, 12).toString('latin1') === 'WEBP' ? 'image/webp'
      : data.subarray(4, 12).toString('latin1').startsWith('ftypavi') ? 'image/avif'
      : null;
   if (!sniffed) return null;
   const s = stored?.trim().toLowerCase();
   return s && s !== sniffed && !(s === 'image/jpg' && sniffed === 'image/jpeg') ? null : sniffed;
}

async function fixedEntries(v: View, r: RegionDef): Promise<Entry[]> {
   const vals = values(v.ctx);
   const out: Entry[] = [];
   for (const e of r.entries) {
      if (!(await v.ev.allows(e))) continue;
      if (e.target && !(await canOpen(v, e.target.page))) continue;
      out.push({
         title: substitute(e.label, vals, false), subtitle: e.description ? substitute(e.description, vals, false) : undefined,
         badge: e.badge ? substitute(e.badge, vals, false) || undefined : undefined, icon: e.icon ?? undefined,
         href: e.target ? targetUrl(v.ctx, e.target) : undefined, dialog: e.target ? dialogAttrs(v.ctx, e.target) : undefined,
      });
   }
   return out;
}

function entriesHtml(v: View, r: RegionDef, entries: Entry[], pageNo: number, hasMore: boolean, search: string | null,
      selection: Selection | null = null): SafeHtml {
   const bar = search !== null ? searchBar(v, r, search, entries.length) : html``;
   if (!entries.length) {
      const title = search ? T('Tidak ada yang cocok') : pageNo > 1 ? T('Tidak ada data lagi') : T('Belum ada data');
      return html`${bar}<div class="r-empty">${icon('inbox')}
         <p class="r-empty__title">${title}</p>
         ${search ? html`<p>${T('Coba kata lain, atau klik Atur ulang.')}</p>` : r.emptyText ? html`<p>${r.emptyText}</p>` : ''}</div>`;
   }
   const name = r.title ?? r.staticId;
   const pager = pagination(v, r, pageNo, entries.length, hasMore, r.type === 'cards' ? T('Kartu') : T('Baris'));
   if (r.type === 'list') {
      return html`${bar}<ul class="r-list" role="list" aria-label="${name}">${entries.map(e => {
         const inner = html`${avatar(e, 'sm')}<span class="r-list__text"><span class="r-list__title">${e.title}</span>${e.subtitle ? html`<span class="r-list__desc">${e.subtitle}</span>` : ''}</span>${e.badge ? html`<span class="r-badge">${e.badge}</span>` : ''}`;
         return html`<li class="r-list__item">${e.href
            ? html`<a class="r-list__row r-list__row--link" href="${e.href}"${e.dialog ?? html``}>${inner}${icon('chevron-right')}</a>`
            : html`<div class="r-list__row">${inner}</div>`}</li>`;
      })}</ul>${pager}`;
   }
   const d = r.display as DisplayDef;
   const withImage = !!d.image;
   const fit = d.image?.fit === 'contain' ? ' r-media--contain' : '';
   if (r.type === 'content_row') {
      const boxes = selection ? entries.filter(e => e.key !== undefined) : [];
      const ticked = boxes.filter(e => selection!.chosen.has(e.key!)).length;
      const selBar = selection && boxes.length ? html`<div class="r-collection__selbar" data-selection="${selection.item}">
         ${selection.multiple ? html`<label class="r-choice" data-select-all hidden><input type="checkbox"${ticked === boxes.length ? raw(' checked') : ''}> <span>${T('Pilih semua di halaman ini')}</span></label>` : ''}
         <p class="r-collection__count" role="status" data-none="${T('Belum ada yang dipilih')}" data-some="${T('%0 dipilih')}">${ticked ? T('%0 dipilih', ticked) : T('Belum ada yang dipilih')}</p>
      </div>` : html``;
      return html`${bar}${selBar}<ul class="r-crow" role="list" aria-label="${name}">${entries.map(e => html`<li class="r-crow__row${selection && e.key !== undefined ? ' r-crow__row--select' : ''}">
         ${selection && e.key !== undefined ? html`<label class="r-crow__check"><input type="${selection.multiple ? 'checkbox' : 'radio'}" name="${selection.item}" value="${e.key}"${selection.chosen.has(e.key) ? raw(' checked') : ''}><span class="r-sr-only">${T('Pilih %0', e.title)}</span></label>` : ''}
         ${e.image ? media(e, `r-crow__media${fit}`) : avatar(e, 'md')}
         <div class="r-crow__main">
            <h3 class="r-crow__title">${titleHtml(e)}</h3>
            ${e.subtitle ? html`<p class="r-crow__desc">${e.subtitle}</p>` : ''}
            ${e.body ? html`<p class="r-crow__body">${e.body}</p>` : ''}
            ${actionsHtml(e, 'r-crow__actions')}
         </div>
         ${e.meta || e.badge ? html`<div class="r-crow__side">${e.meta ? html`<span class="r-crow__meta">${e.meta}</span>` : ''}${e.badge ? html`<span class="r-badge">${e.badge}</span>` : ''}</div>` : ''}
      </li>`)}</ul>${pager}`;
   }
   const perRow = d.per_row ?? 3;
   const start = withImage && d.image!.position === 'start';
   return html`${bar}<ul class="r-cards r-cards--${perRow}" role="list" aria-label="${name}">${entries.map(e => html`<li class="r-card${e.href ? ' r-card--link' : ''}${withImage ? (start ? ' r-card--media-start' : ' r-card--media-top') : ''}">
      ${withImage ? media(e, `r-card__media${fit}`) : ''}
      <div class="r-card__content">
         <div class="r-card__head">
            ${withImage ? '' : avatar(e, 'md')}
            <div class="r-card__heading">
               <h3 class="r-card__title">${titleHtml(e)}</h3>
               ${e.subtitle ? html`<p class="r-card__subtitle">${e.subtitle}</p>` : ''}
            </div>
            ${e.badge ? html`<span class="r-badge">${e.badge}</span>` : ''}
         </div>
         ${e.body ? html`<p class="r-card__body">${e.body}</p>` : ''}
         ${e.meta ? html`<p class="r-card__meta">${e.meta}</p>` : ''}
         ${actionsHtml(e, 'r-card__actions')}
      </div>
   </li>`)}</ul>${pager}`;
}

/** the entry's image, or (cards) an empty frame of the same size so cards line up; a content row falls back to its avatar */
function media(e: Entry, cls: string): SafeHtml {
   return e.image
      ? html`<img class="${cls}" src="${e.image.src}" alt="${e.image.alt}" loading="lazy" decoding="async">`
      : html`<span class="${cls} r-media--none" aria-hidden="true">${icon('image')}</span>`;
}

function actionsHtml(e: Entry, cls: string): SafeHtml {
   if (!e.actions?.length) return html``;
   const style = (s?: string) => s === 'primary' ? ' r-btn--primary' : s === 'danger' ? ' r-btn--danger' : s === 'ghost' ? ' r-btn--ghost' : '';
   // a group named after the entry, so "Ubah" is read as "Ubah, Dewi Lestari" by screen readers
   return html`<div class="${cls}" role="group" aria-label="${T('Aksi %0', e.title)}">${e.actions.map(a =>
      html`<a class="r-btn r-btn--sm${style(a.style)}" href="${a.href}"${a.dialog ?? html``}>${a.icon && hasIcon(a.icon) ? icon(a.icon) : ''}${a.label}</a>`)}</div>`;
}

function titleHtml(e: Entry): SafeHtml {
   return e.href ? html`<a class="r-stretch" href="${e.href}"${e.dialog ?? html``}>${e.title}</a>` : html`${e.title}`;
}

/** An icon from the set, else initials, else nothing. An unknown icon name (from data) falls back to initials. */
function avatar(e: Entry, size: 'sm' | 'md'): SafeHtml {
   if (e.icon && hasIcon(e.icon)) return html`<span class="r-avatar r-avatar--${size}" aria-hidden="true">${icon(e.icon)}</span>`;
   const source = e.initials ?? (e.icon ? e.title : undefined);
   if (!source) return html``;
   return html`<span class="r-avatar r-avatar--${size} r-avatar--text" aria-hidden="true">${initials(source)}</span>`;
}

/** First letter of the first two words, by character (not UTF-16 unit), upper case. */
export function initials(s: string): string {
   return s.trim().split(/\s+/).slice(0, 2).map(w => Array.from(w)[0] ?? '').join('').toLocaleUpperCase('id-ID');
}
