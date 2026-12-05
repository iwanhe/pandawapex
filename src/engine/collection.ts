import { toText } from './db.ts';
import { html, type SafeHtml } from './html.ts';
import type { DisplayDef, RegionDef } from './model.ts';
import { canOpen, dialogAttrs, pagination, rowSubstitute, targetUrl, type View } from './runtime.ts';
import { alert, hasIcon, icon } from './templates.ts';
import { inSavepoint, pgMessage, runSql, substitute, values } from './usercode.ts';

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

interface Entry {
   title: string; subtitle?: string; body?: string; badge?: string; meta?: string;
   icon?: string; initials?: string; href?: string; dialog?: SafeHtml;
}

export async function renderCollection(v: View, r: RegionDef): Promise<SafeHtml> {
   if (r.type === 'list' && r.entries.length) return entriesHtml(v, r, await fixedEntries(v, r), 1, false);
   const { ctx, rs } = v;
   const c = v.ev.c;
   const pageNo = Math.max(1, Number.parseInt(rs.query?.[`p_${r.staticId}`] ?? '1', 10) || 1);
   const size = r.pageSize;
   const res = await inSavepoint(c, () => runSql(c, ctx, r.source ?? 'select 1', [size + 1, (pageNo - 1) * size],
      (sql, n) => `select * from (${sql}) rpx_q limit $${n} offset $${n + 1}`));
   if (!res.ok) return alert('danger', 'Data gagal dimuat.', html`<p class="r-mono">${pgMessage(res.error)}</p>`);
   const fields = res.value.fields.map(f => f.name.toUpperCase());
   const rows = res.value.rows.slice(0, size).map(arr => {
      const o: Record<string, string | null> = {};
      fields.forEach((f, i) => { o[f] = toText(arr[i]); });
      return o;
   });
   const d = r.display!;
   const vals = values(ctx);
   // app items first, then the row: a value read from the table is never itself read as &ITEM.
   const text = (tpl: string | undefined, row: Record<string, string | null>) =>
      tpl === undefined ? undefined : rowSubstitute(substitute(tpl, vals, false), row).trim() || undefined;
   const linkOk = d.link ? await canOpen(v, d.link.page) : false;
   const entries = rows.map((row): Entry => ({
      title: text(d.title, row) ?? '', subtitle: text(d.subtitle, row), body: text(d.body, row), badge: text(d.badge, row),
      meta: text(d.meta, row), icon: text(d.icon, row), initials: text(d.initials, row),
      href: d.link && linkOk ? targetUrl(ctx, d.link, row) : undefined,
      dialog: d.link && linkOk ? dialogAttrs(ctx, d.link) : undefined,
   }));
   return entriesHtml(v, r, entries, pageNo, rows.length < res.value.rows.length);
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

function entriesHtml(v: View, r: RegionDef, entries: Entry[], pageNo: number, hasMore: boolean): SafeHtml {
   if (!entries.length) {
      return html`<div class="r-empty">${icon('inbox')}
         <p class="r-empty__title">${pageNo > 1 ? 'Tidak ada data lagi' : 'Belum ada data'}</p>
         ${r.emptyText ? html`<p>${r.emptyText}</p>` : ''}</div>`;
   }
   const name = r.title ?? r.staticId;
   const pager = pagination(v, r, pageNo, entries.length, hasMore, r.type === 'cards' ? 'Kartu' : 'Baris');
   if (r.type === 'list') {
      return html`<ul class="r-list" role="list" aria-label="${name}">${entries.map(e => {
         const inner = html`${avatar(e, 'sm')}<span class="r-list__text"><span class="r-list__title">${e.title}</span>${e.subtitle ? html`<span class="r-list__desc">${e.subtitle}</span>` : ''}</span>${e.badge ? html`<span class="r-badge">${e.badge}</span>` : ''}`;
         return html`<li class="r-list__item">${e.href
            ? html`<a class="r-list__row r-list__row--link" href="${e.href}"${e.dialog ?? html``}>${inner}${icon('chevron-right')}</a>`
            : html`<div class="r-list__row">${inner}</div>`}</li>`;
      })}</ul>${pager}`;
   }
   if (r.type === 'content_row') {
      return html`<ul class="r-crow" role="list" aria-label="${name}">${entries.map(e => html`<li class="r-crow__row">
         ${avatar(e, 'md')}
         <div class="r-crow__main">
            <h3 class="r-crow__title">${titleHtml(e)}</h3>
            ${e.subtitle ? html`<p class="r-crow__desc">${e.subtitle}</p>` : ''}
            ${e.body ? html`<p class="r-crow__body">${e.body}</p>` : ''}
         </div>
         ${e.meta || e.badge ? html`<div class="r-crow__side">${e.meta ? html`<span class="r-crow__meta">${e.meta}</span>` : ''}${e.badge ? html`<span class="r-badge">${e.badge}</span>` : ''}</div>` : ''}
      </li>`)}</ul>${pager}`;
   }
   const perRow = (r.display as DisplayDef).per_row ?? 3;
   return html`<ul class="r-cards r-cards--${perRow}" role="list" aria-label="${name}">${entries.map(e => html`<li class="r-card${e.href ? ' r-card--link' : ''}">
      <div class="r-card__head">
         ${avatar(e, 'md')}
         <div class="r-card__heading">
            <h3 class="r-card__title">${titleHtml(e)}</h3>
            ${e.subtitle ? html`<p class="r-card__subtitle">${e.subtitle}</p>` : ''}
         </div>
         ${e.badge ? html`<span class="r-badge">${e.badge}</span>` : ''}
      </div>
      ${e.body ? html`<p class="r-card__body">${e.body}</p>` : ''}
      ${e.meta ? html`<p class="r-card__meta">${e.meta}</p>` : ''}
   </li>`)}</ul>${pager}`;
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
