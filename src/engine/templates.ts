import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { attrIf, html, raw, type SafeHtml } from './html.ts';
import type { AppDef, NavDef, PageDef } from './model.ts';
import { clientTexts, T, uiLang, uiScript, uiTheme } from './ui-text.ts';

// Page and component templates built on the design-system primitives (src/client/components.css).
// All copy here is original; labels default to Bahasa Indonesia.

const ICON_DIR = join(import.meta.dirname, '../client/icons');
const icons = new Map<string, string>();
for (const f of readdirSync(ICON_DIR).filter(f => f.endsWith('.svg'))) {
   const svg = readFileSync(join(ICON_DIR, f), 'utf8').replace(/<!--[\s\S]*?-->/g, '').replace(/\sclass="[^"]*"/, '').trim();
   icons.set(f.slice(0, -4), svg.replace('<svg', '<svg class="r-icon" aria-hidden="true" focusable="false"'));
}
/** whether the icon set has this name (an icon taken from a query column may not exist) */
export function hasIcon(name: string): boolean {
   return icons.has(name);
}

export function icon(name: string | null | undefined): SafeHtml {
   return raw(name ? icons.get(name) ?? '' : '');
}

export interface ShellArgs {
   app: AppDef;
   page: PageDef;
   /** navigation entries the user may see (already filtered by authorization and conditions) */
   nav: NavDef[];
   /** whether the breadcrumb parent page may be opened by this user */
   parentAllowed: boolean;
   username: string | null;
   csrf: string;
   logoutUrl: string;
   pageUrl: (no: number) => string;
   title: string;
   headerActions: SafeHtml;
   body: SafeHtml;
   messages: SafeHtml;
   /** developer toolbar (only for a developer of this workspace signed in to the builder in the same browser) */
   toolbar?: SafeHtml;
   /** the languages a user may choose (only when the application offers more than one) */
   langs?: LangLink[];
}

/** a language a user may switch to: code, its own name, where the link goes, whether it is the current one */
export interface LangLink { code: string; name: string; href: string; current: boolean }

/** ID · EN: each language in its own language (lang, hreflang); the current one marked */
export function langSwitch(langs: LangLink[] | undefined, cls = 'r-lang'): SafeHtml {
   if (!langs || langs.length < 2) return html``;
   return html`<nav class="${cls}" aria-label="Bahasa / Language"><ul>${langs.map(l => html`<li><a href="${l.href}" lang="${l.code}" hreflang="${l.code}" title="${l.name}"${l.current ? raw(' aria-current="true"') : ''}>${l.code.toUpperCase()}</a></li>`)}</ul></nav>`;
}

// A version on the address of each script and style sheet (a hash of its content when the server starts), so a browser
// fetches the new file after an update by itself: no Ctrl+F5. The server serves versioned addresses as immutable.
const CLIENT_DIR = join(import.meta.dirname, '../client');
const assetVersions = new Map<string, string>();
export function assetUrl(name: string): string {
   let v = assetVersions.get(name);
   if (!v) {
      v = createHash('sha256').update(readFileSync(join(CLIENT_DIR, name))).digest('hex').slice(0, 10);
      assetVersions.set(name, v);
   }
   return `/static/${name}?v=${v}`;
}

export function document(title: string, body: SafeHtml, bodyClass = '', lang?: string): SafeHtml {
   lang ??= uiLang() || 'id';
   // the browser script's own texts in this page's language (not executed: CSP allows it)
   const texts = clientTexts();
   // the application's theme (tokens only), after the design system so that it wins
   const theme = uiTheme();
   // the application's own JavaScript (same origin, after rpx.js: it registers functions with rpx.define)
   const appScript = uiScript();
   const ui = texts ? raw(`<script type="application/json" id="rpx-ui">${JSON.stringify(texts).replace(/</g, '\\u003c')}</script>\n`) : '';
   return html`<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<link rel="icon" href="data:,">
<link rel="stylesheet" href="${assetUrl('fonts.css')}">
<link rel="stylesheet" href="${assetUrl('tokens.css')}">
<link rel="stylesheet" href="${assetUrl('components.css')}">${theme ? html`
<link rel="stylesheet" href="${theme}">` : ''}
${ui}<script src="${assetUrl('rpx.js')}" defer></script>${appScript ? html`
<script src="${appScript}" defer></script>` : ''}
</head>
<body${bodyClass ? raw(` class="${bodyClass}"`) : ''}>
${body}
</body>
</html>`;
}

function navList(entries: NavDef[], current: number, pageUrl: (no: number) => string): SafeHtml {
   if (!entries.length) return html``;
   return html`<ul>${entries.map(e => {
      const href = e.target.page !== undefined ? pageUrl(e.target.page) : e.target.url ?? '#';
      const isCurrent = e.target.page === current;
      return html`<li><a href="${href}"${isCurrent ? raw(' aria-current="page"') : ''}>${icon(e.icon)}<span class="r-nav__label">${e.label}</span></a>${navList(e.children, current, pageUrl)}</li>`;
   })}</ul>`;
}

export function shell(a: ShellArgs): SafeHtml {
   const parent = a.page.breadcrumbParent !== null && a.parentAllowed ? a.app.pages.get(a.page.breadcrumbParent) : undefined;
   const user = a.username
      ? html`<form method="post" action="${a.logoutUrl}" class="r-header__user">
            <input type="hidden" name="__csrf" value="${a.csrf}">
            <span class="r-header__name">${icon('user')} ${a.username}</span>
            <button type="submit" class="r-btn r-btn--ghost r-btn--sm">${icon('log-out')} ${T('Keluar')}</button>
         </form>`
      : html``;
   const logo = a.app.theme.logo;
   const body = html`<a class="r-skip" href="#main">${T('Lompat ke konten')}</a>
<div class="r-shell">
  <header class="r-header">
    <button type="button" class="r-btn r-btn--ghost r-btn--icon" data-nav-toggle aria-controls="r-nav" aria-label="${T('Tampilkan atau sembunyikan navigasi')}">${icon('menu')}</button>
    <a class="r-header__app" href="${a.pageUrl(a.app.homePage)}">${logo ? html`<img class="r-header__logo" src="${logo.image}" alt="${logo.alt}">` : ''}<span>${a.app.name}</span></a>
    <span class="r-header__spacer"></span>
    ${langSwitch(a.langs)}
    ${user}
  </header>
  <nav class="r-nav" id="r-nav" aria-label="${T('Navigasi utama')}">${navList(a.nav, a.page.no, a.pageUrl)}</nav>
  <main class="r-main" id="main">
    ${parent ? html`<nav class="r-breadcrumb" aria-label="Breadcrumb"><ol><li><a href="${a.pageUrl(parent.no)}">${parent.title ?? parent.name}</a></li><li aria-current="page">${a.title}</li></ol></nav>` : ''}
    <div class="r-page-head">
      <h1>${a.title}</h1>
      ${a.headerActions}
    </div>
    ${a.messages}
    ${a.body}
  </main>
</div>${a.toolbar ?? ''}`;
   return document(`${a.title} · ${a.app.name}`, body, '', a.app.lang);
}

/** Developer toolbar → Session: the session state of this app session, for a developer of the workspace */
export function sessionStatePage(a: {
   appName: string; pageNo: number; backHref: string; username: string; sessionShort: string; debugOn: boolean;
   groups: { title: string; rows: { name: string; value: string | null; masked: boolean }[] }[]; internal: number;
   collections?: { name: string; count: number; members: { seq: number; data: string }[] }[];
}): SafeHtml {
   const shown = (r: { value: string | null; masked: boolean }) =>
      r.masked ? html`<span class="r-muted">(disembunyikan)</span>`
      : r.value === null ? html`<span class="r-muted">(kosong)</span>`
      : html`<code>${r.value.length > 500 ? `${r.value.slice(0, 500)} …` : r.value}</code>`;
   const body = html`<main class="r-devpage" id="main">
  <p><a href="${a.backHref}">${icon('chevron-left')} Kembali ke halaman ${a.pageNo}</a></p>
  <h1>Session state</h1>
  <p class="r-muted">${a.appName} · pengguna <strong>${a.username}</strong> · session ${a.sessionShort}… · debug ${a.debugOn ? 'nyala' : 'mati'}</p>
  ${a.groups.map(g => html`<section class="r-region">
    <div class="r-region__header"><h2 class="r-region__title">${g.title}</h2></div>
    <div class="r-region__body">${g.rows.length ? html`<div class="r-table-wrap"><table class="r-table">
      <thead><tr><th scope="col">Item</th><th scope="col">Nilai</th></tr></thead>
      <tbody>${g.rows.map(r => html`<tr><th scope="row"><code>${r.name}</code></th><td>${shown(r)}</td></tr>`)}</tbody>
    </table></div>` : html`<p class="r-muted">Tidak ada nilai.</p>`}</div>
  </section>`)}
  <section class="r-region">
    <div class="r-region__header"><h2 class="r-region__title">Collection</h2></div>
    <div class="r-region__body">${a.collections?.length ? a.collections.map(c => html`<h3 class="r-devpage__sub"><code>${c.name}</code> · ${c.count} anggota</h3>
      ${c.members.length ? html`<div class="r-table-wrap"><table class="r-table">
        <thead><tr><th scope="col">seq_id</th><th scope="col">Data</th></tr></thead>
        <tbody>${c.members.map(m => html`<tr><th scope="row">${m.seq}</th><td><code>${m.data.length > 500 ? `${m.data.slice(0, 500)} …` : m.data}</code></td></tr>`)}</tbody>
      </table></div>${c.count > c.members.length ? html`<p class="r-muted">${c.count - c.members.length} anggota lain tidak ditampilkan.</p>` : ''}` : html`<p class="r-muted">Kosong.</p>`}`)
      : html`<p class="r-muted">Sesi ini belum punya collection.</p>`}</div>
  </section>
  <p class="r-muted">${a.internal} nilai internal (token formulir, pilihan grid, dan sejenisnya) tidak ditampilkan. Kata sandi selalu disembunyikan.</p>
</main>`;
   return document(`Session state · ${a.appName}`, body);
}

/** the developer toolbar under every page (padanan APEX Developer Toolbar) */
export function devToolbar(t: { username: string; pageNo: number; appHome: string; designer: string; session: string; debugAction: string; debugLog: string; debugOn: boolean; csrf: string }): SafeHtml {
   return html`<aside class="r-devbar" aria-label="Toolbar developer">
  <span class="r-devbar__who">${icon('settings')} ${t.username}</span>
  <a class="r-btn r-btn--sm" href="${t.appHome}">${icon('layout-grid')} Aplikasi</a>
  <a class="r-btn r-btn--sm" href="${t.designer}">${icon('pencil')} Ubah halaman ${t.pageNo}</a>
  <a class="r-btn r-btn--sm" href="${t.session}">${icon('table')} Session</a>
  <form method="post" action="${t.debugAction}" class="r-devbar__form">
    <input type="hidden" name="__csrf" value="${t.csrf}">
    <button type="submit" class="r-btn r-btn--sm" aria-pressed="${t.debugOn ? 'true' : 'false'}">${icon('search')} Debug: ${t.debugOn ? 'nyala' : 'mati'}</button>
  </form>
  <a class="r-btn r-btn--sm" href="${t.debugLog}">${icon('file-text')} Lihat debug</a>
</aside>`;
}

export function alert(kind: 'success' | 'danger' | 'warning' | 'info', title: string | SafeHtml, detail?: SafeHtml | string, attrs?: SafeHtml): SafeHtml {
   const ic = { success: 'circle-check', danger: 'circle-x', warning: 'triangle-alert', info: 'info' }[kind];
   const role = kind === 'danger' ? 'alert' : 'status';
   return html`<div class="r-alert r-alert--${kind}" role="${role}"${attrs ?? ''}><span class="r-alert__icon">${icon(ic)}</span><div class="r-alert__body"><p class="r-alert__title">${title}</p>${detail ?? ''}</div></div>`;
}

export function loginPage(args: {
   appName: string; action: string; csrf: string; username: string; error: string | null; info: string | null; returnTo: string;
   sso?: { label: string; href: string } | null; showForm?: boolean; lang?: string; langs?: LangLink[];
   logo?: { image: string; alt: string } | null;
}): SafeHtml {
   const showForm = args.showForm ?? true;
   const sso = args.sso
      ? html`<a class="r-btn r-btn--primary r-btn--lg r-btn--block" href="${args.sso.href}">${icon('key-round')} ${args.sso.label}</a>
             ${showForm ? html`<p class="r-divider">${T('atau dengan akun aplikasi')}</p>` : ''}`
      : html``;
   const body = html`<main class="r-login" id="main">
  <div class="r-login__card">
    <div class="r-login__brand">${args.logo ? html`<img class="r-login__logo" src="${args.logo.image}" alt="${args.logo.alt}">` : icon('layout-grid')} ${args.appName}</div>
    ${langSwitch(args.langs, 'r-lang r-lang--login')}
    <form class="r-region" method="post" action="${args.action}" novalidate>
      <div class="r-region__header"><h1 class="r-region__title">${T('Masuk')}</h1></div>
      <div class="r-region__body">
        ${args.error ? alert('danger', args.error) : ''}
        ${args.info ? alert('info', args.info) : ''}
        ${sso}
        ${showForm ? html`<input type="hidden" name="__csrf" value="${args.csrf}">
        <input type="hidden" name="return" value="${args.returnTo}">
        <div class="r-form">
          <div class="r-field r-col-12"><label class="r-label" for="username">${T('Nama pengguna')}</label>
            <input class="r-input" id="username" name="username" autocomplete="username" required value="${args.username}"${attrIf('autofocus', !args.username && !args.sso)}></div>
          <div class="r-field r-col-12"><label class="r-label" for="password">${T('Kata sandi')}</label>
            <input class="r-input" id="password" name="password" type="password" autocomplete="current-password" required${attrIf('autofocus', !!args.username)}></div>
        </div>` : ''}
      </div>
      ${showForm ? html`<div class="r-region__footer"><button type="submit" class="r-btn${args.sso ? '' : ' r-btn--primary'}">${T('Masuk')}</button></div>` : ''}
    </form>
  </div>
</main>`;
   return document(`${T('Masuk')} · ${args.appName}`, body, '', args.lang);
}

export function errorPage(status: number, title: string, message: string, backHref: string | null): SafeHtml {
   const body = html`<main class="r-login" id="main">
  <div class="r-login__card">
    <div class="r-region">
      <div class="r-region__body">
        <div class="r-empty">${icon(status === 403 ? 'triangle-alert' : 'circle-x')}
          <h1 class="r-empty__title">${title}</h1>
          <p class="r-error-page__msg">${message}</p>
          ${backHref ? html`<a class="r-btn r-btn--sm" href="${backHref}">${T('Kembali')}</a>` : ''}
        </div>
      </div>
    </div>
    <p class="r-help r-error-page__code">${T('Kode: %0', status)}</p>
  </div>
</main>`;
   return document(title, body);
}

/** A modal page rendered inside the dialog iframe of its calling page (no header or navigation). */
export function dialogDocument(title: string, messages: SafeHtml, body: SafeHtml, lang?: string): SafeHtml {
   return document(title, html`<main class="r-dialog-page" id="main">${messages}${body}</main>`, 'r-in-dialog', lang);
}

/** Response to a modal page that finished: rpx.js tells the calling page to close the dialog and refresh. */
export function dialogClosed(): SafeHtml {
   return document(T('Selesai'), html`<main class="r-dialog-page" data-dialog-close><p class="r-sr-only">${T('Dialog ditutup.')}</p></main>`, 'r-in-dialog');
}

/** Inside a dialog, but the whole window has to go somewhere (session ended): rpx.js navigates the top window. */
export function dialogTopRedirect(url: string): SafeHtml {
   return document(T('Mengalihkan'), html`<main class="r-dialog-page" data-top-redirect="${url}"><p><a href="${url}" target="_top">${T('Lanjutkan')}</a></p></main>`, 'r-in-dialog');
}
