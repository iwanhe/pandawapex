import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { attrIf, html, raw, type SafeHtml } from '../engine/html.ts';
import { loadApp } from '../engine/model.ts';
import { HttpError } from '../engine/runtime.ts';
import { alert, icon } from '../engine/templates.ts';
import {
   checkTheme, contrastReport, darkAccentOf, DEFAULT_ACCENT, isHex, LOGO_MAX_KB, logoType, ratio, themeCss, themeOf,
   type ThemeDef, type ThemeSpec,
} from '../engine/theme.ts';
import { exportSpec, specToYaml } from '../spec/export.ts';
import { SpecError, type AppSpec } from '../spec/import.ts';
import type { DesignerContext } from './designer.ts';
import { setFlash, StaleVersion, takeFlash, type DevSession, type Flash } from './session.ts';
import { appUrl, runUrl, shell } from './views.ts';

// Builder → Tampilan (Paket B; padanan APEX Theme Roller). The application's main color, light/dark mode, density,
// corners, navigation color, and logo, with a preview that follows the form as it changes. Saving writes `theme:` of the
// spec and imports it again (same checks and version history as any change).

const MODES: [ThemeDef['mode'], string, string][] = [
   ['light', 'Terang', 'selalu terang'], ['dark', 'Gelap', 'selalu gelap'], ['auto', 'Ikuti perangkat', 'terang atau gelap sesuai pengaturan perangkat pengguna'],
];
const NAVS: [ThemeDef['navigation'], string][] = [['dark', 'Gelap'], ['light', 'Terang']];
const DENSITIES: [ThemeDef['density'], string, string][] = [['comfortable', 'Lega', 'bawaan'], ['compact', 'Rapat', 'isian dan jarak lebih kecil, lebih banyak baris terlihat']];
const RADII: [ThemeDef['radius'], string][] = [['none', 'Tanpa sudut'], ['small', 'Kecil'], ['medium', 'Sedang (bawaan)'], ['large', 'Besar']];

/** what the form holds: the spec's theme, or what was typed */
interface Form {
   accent: string; accentDark: string; mode: ThemeDef['mode']; navigation: ThemeDef['navigation'];
   density: ThemeDef['density']; radius: ThemeDef['radius']; logo: ThemeDef['logo']; logoAlt: string;
}
const formOf = (t: ThemeDef): Form => ({
   accent: t.accent ?? '', accentDark: t.accentDark ?? '', mode: t.mode, navigation: t.navigation, density: t.density,
   radius: t.radius, logo: t.logo, logoAlt: t.logo?.alt ?? '',
});
const pick = <T extends string>(v: unknown, list: readonly (readonly [T, ...string[]])[], dflt: T): T =>
   (list.find(x => x[0] === v)?.[0] ?? dflt);

/** the theme for the preview from the address of the preview stylesheet; anything not valid falls back to the default */
function fromQuery(q: Record<string, unknown>): ThemeDef {
   const hex = (v: unknown) => (typeof v === 'string' && isHex(v.trim()) ? v.trim().toLowerCase() : null);
   const t = themeOf({});
   t.accent = hex(q.accent); t.accentDark = hex(q.accent_dark);
   t.mode = pick(q.mode, MODES, 'light'); t.navigation = pick(q.navigation, NAVS, 'dark');
   t.density = pick(q.density, DENSITIES, 'comfortable'); t.radius = pick(q.radius, RADII, 'medium');
   // the preview of "follow the device" shows the mode picked under the preview
   if (t.mode === 'auto') t.mode = q.view === 'dark' ? 'dark' : 'light';
   return t;
}
const previewQuery = (f: Form, view: string) => new URLSearchParams({
   accent: f.accent, accent_dark: f.accentDark, mode: f.mode, navigation: f.navigation, density: f.density, radius: f.radius, view,
}).toString();

/** the spec's theme from the form; defaults are left out so the spec stays short */
function specOf(f: Form): ThemeSpec | undefined {
   const t: ThemeSpec = {};
   if (f.accent) t.accent = f.accent.toLowerCase();
   if (f.accentDark) t.accent_dark = f.accentDark.toLowerCase();
   if (f.mode !== 'light') t.mode = f.mode;
   if (f.density !== 'comfortable') t.density = f.density;
   if (f.radius !== 'medium') t.radius = f.radius;
   if (f.navigation !== 'dark') t.navigation = f.navigation;
   if (f.logo) t.logo = f.logoAlt.trim() ? { image: f.logo.image, alt: f.logoAlt.trim() } : { image: f.logo.image };
   return Object.keys(t).length ? t : undefined;
}

function reportList(t: ThemeDef): SafeHtml {
   return html`${contrastReport(t).map(r => html`<li class="r-theme-report__row">
      <span class="r-badge r-badge--${r.ok ? 'success' : 'danger'}">${icon(r.ok ? 'circle-check' : 'circle-x')} ${r.ok ? 'Lolos' : 'Kurang'}</span>
      <span>${r.label}: <strong>${ratio(r.value)}</strong></span></li>`)}`;
}

interface ViewArgs { app: { alias: string; name: string }; version: string; form: Form; problems?: string[]; conflict?: boolean; view: 'light' | 'dark' }

function view(dev: DevSession, flash: Flash | null, a: ViewArgs): SafeHtml {
   const base = `${appUrl(a.app.alias)}/theme`;
   const f = a.form;
   const crumbs = [{ label: 'Aplikasi', href: '/builder/apps' }, { label: a.app.name, href: appUrl(a.app.alias) }];
   const current = fromQuery({ accent: f.accent, accent_dark: f.accentDark, mode: f.mode, navigation: f.navigation, density: f.density, radius: f.radius });
   current.mode = f.mode;
   const problems = a.conflict
      ? alert('warning', 'Aplikasi sudah diubah developer lain.', html`<p>Isian Anda masih di bawah. Klik <strong>Simpan</strong> lagi untuk menimpa, atau muat ulang halaman ini dulu.</p>`, raw(' tabindex="-1" data-error-summary'))
      : a.problems?.length ? alert('danger', 'Tampilan tidak disimpan.', html`<ul>${a.problems.map(x => html`<li>${x}</li>`)}</ul>`, raw(' tabindex="-1" data-error-summary')) : html``;
   const radios = <T extends string>(name: string, legend: string, list: readonly (readonly [T, string, string?])[], value: T) => {
      const hints = list.filter(x => x[2]);
      return html`<fieldset class="r-field r-col-12 r-fieldset"${hints.length ? raw(` aria-describedby="th-${name}-help"`) : ''}>
      <legend class="r-label">${legend}</legend>
      <div class="r-choice-group r-choice-group--inline">${list.map(([v, label]) => html`<label class="r-choice"><input type="radio" name="${name}" value="${v}"${attrIf('checked', v === value)}> ${label}</label>`)}</div>
      ${hints.length ? html`<p class="r-help" id="th-${name}-help">${hints.map(([, label, hint], i) => html`${i ? ' ' : ''}<strong>${label}</strong>: ${hint}.`)}</p>` : ''}
   </fieldset>`;
   };
   const color = (name: string, id: string, label: string, value: string, help: string, placeholder: string, pickDefault: string) => html`<div class="r-field r-col-6">
      <label class="r-label" for="${id}">${label}</label>
      <div class="r-theme-color">
        <input class="r-input r-mono" id="${id}" name="${name}" value="${value}" placeholder="${placeholder}" autocomplete="off" spellcheck="false" pattern="#[0-9a-fA-F]{6}" aria-describedby="${id}-help" data-theme-hex>
        <input type="color" class="r-theme-color__pick" value="${value || pickDefault}" aria-label="Pilih ${label.toLowerCase()} dari palet" data-theme-pick="${id}" tabindex="-1">
      </div>
      <p class="r-help" id="${id}-help">${help}</p>
   </div>`;
   const logo = html`<div class="r-field r-col-12">
      <span class="r-label" id="th-logo-label">Logo</span>
      <div class="r-theme-logo">
        <img class="r-theme-logo__img" id="th-logo-img" src="${f.logo?.image ?? ''}" alt="Logo sekarang"${attrIf('hidden', !f.logo)}>
        <div class="r-theme-logo__fields">
          <label class="r-label" for="th-logo">Pilih berkas logo</label>
          <input class="r-input" type="file" id="th-logo" name="logo" accept="image/png,image/jpeg,image/webp" aria-describedby="th-logo-help" data-theme-logo>
          <p class="r-help" id="th-logo-help">PNG, JPEG, atau WebP, paling besar ${LOGO_MAX_KB} KB. Tampil di kiri nama aplikasi (tinggi 28 px) dan di halaman login. SVG tidak diterima.</p>
          ${f.logo ? html`<label class="r-choice"><input type="checkbox" name="logo_remove" value="1"> Hapus logo</label>` : ''}
          <label class="r-label" for="th-logo-alt">Teks logo untuk pembaca layar</label>
          <input class="r-input" id="th-logo-alt" name="logo_alt" value="${f.logoAlt}" maxlength="120" aria-describedby="th-logo-alt-help">
          <p class="r-help" id="th-logo-alt-help">Kosongkan bila logo hanya hiasan di samping nama aplikasi.</p>
        </div>
      </div>
   </div>`;
   const sample = html`<div class="r-theme-preview" id="theme-preview" data-theme-preview inert>
      <div class="r-theme-preview__bar"><img class="r-header__logo" id="th-preview-logo" src="${f.logo?.image ?? ''}" alt=""${attrIf('hidden', !f.logo)}><span>${a.app.name}</span><span class="r-header__spacer"></span><span class="r-theme-preview__user">${icon('user')} pengguna</span></div>
      <div class="r-theme-preview__body">
        <ul class="r-theme-preview__nav"><li><a href="#theme-preview" aria-current="page">${icon('house')} Beranda</a></li><li><a href="#theme-preview">${icon('users')} Karyawan</a></li></ul>
        <div class="r-theme-preview__main">
          <div class="r-region"><div class="r-region__header"><h3 class="r-region__title">Contoh region</h3></div>
            <div class="r-region__body r-builder-stack">
              ${alert('info', 'Pesan informasi', html`<p>Dengan <a href="#theme-preview">tautan</a> di dalamnya.</p>`)}
              <div class="r-form"><div class="r-field r-col-6"><label class="r-label" for="th-sample-input">Isian</label><input class="r-input" id="th-sample-input" value="Teks contoh"></div></div>
              <div class="r-theme-preview__row"><button type="button" class="r-btn r-btn--primary">${icon('save')} Simpan</button><button type="button" class="r-btn">Batal</button><button type="button" class="r-btn r-btn--danger">${icon('trash-2')} Hapus</button>
                <span class="r-badge r-badge--success">Aktif</span><span class="r-badge r-badge--warning">Kontrak</span></div>
              <div class="r-table-wrap"><table class="r-table"><thead><tr><th scope="col">Nama</th><th scope="col">Jabatan</th></tr></thead>
                <tbody><tr><td><a href="#theme-preview">Sri Wahyuni</a></td><td>Analis</td></tr><tr aria-selected="true"><td><a href="#theme-preview">Yusuf Hidayat</a></td><td>Pengembang</td></tr></tbody></table></div>
            </div></div>
        </div>
      </div>
   </div>`;
   const body = html`<link rel="stylesheet" id="theme-preview-css" href="${base}/preview.css?${previewQuery(f, a.view)}" data-base="${base}/preview.css">
<form class="r-theme" method="post" action="${base}" enctype="multipart/form-data" novalidate aria-labelledby="th-title" data-theme-form="${base}/preview">
  <input type="hidden" name="__csrf" value="${dev.csrf}"><input type="hidden" name="version" value="${a.version}">
  <div class="r-region">
    <div class="r-region__header"><h2 class="r-region__title" id="th-title">Tampilan aplikasi</h2></div>
    <div class="r-region__body">
      ${problems}
      <div class="r-form">
        ${color('accent', 'th-accent', 'Warna utama', f.accent, 'Untuk tombol utama, tautan, dan fokus. Tulis #rrggbb; kosong = biru bawaan. Harus terbaca minimal 4,5:1 di atas putih.', DEFAULT_ACCENT, DEFAULT_ACCENT)}
        ${color('accent_dark', 'th-accent-dark', 'Warna utama mode gelap', f.accentDark, 'Kosong = dicerahkan sendiri dari warna utama sampai terbaca di latar gelap; hasilnya tampil di pratinjau mode gelap.', 'otomatis', darkAccentOf(themeOf({ accent: isHex(f.accent) ? f.accent : undefined })))}
        ${radios('mode', 'Mode', MODES, f.mode)}
        ${radios('navigation', 'Header dan navigasi', NAVS, f.navigation)}
        ${radios('density', 'Kepadatan', DENSITIES, f.density)}
        <div class="r-field r-col-6"><label class="r-label" for="th-radius">Sudut</label>
          <select class="r-input" id="th-radius" name="radius">${RADII.map(([v, l]) => html`<option value="${v}"${attrIf('selected', v === f.radius)}>${l}</option>`)}</select></div>
        ${logo}
      </div>
      <h3 class="r-theme__sub">Kontras</h3>
      <ul class="r-theme-report" id="theme-report" aria-live="polite">${reportList(current)}</ul>
    </div>
    <div class="r-region__footer">
      <button type="submit" class="r-btn r-btn--primary">${icon('save')} Simpan</button>
      <button type="submit" class="r-btn" name="reset" value="1" data-confirm="Kembalikan tampilan bawaan? Warna, mode, dan logo dihapus dari aplikasi ini.">${icon('undo-2')} Kembalikan bawaan</button>
    </div>
  </div>
  <section class="r-region" aria-labelledby="th-preview-title">
    <div class="r-region__header"><h2 class="r-region__title" id="th-preview-title">Pratinjau</h2>
      <div class="r-choice-group r-choice-group--inline" role="radiogroup" aria-label="Pratinjau mode">
        <label class="r-choice"><input type="radio" name="view" value="light"${attrIf('checked', a.view === 'light')} data-theme-view> Terang</label>
        <label class="r-choice"><input type="radio" name="view" value="dark"${attrIf('checked', a.view === 'dark')} data-theme-view> Gelap</label>
      </div></div>
    <div class="r-region__body"><p class="r-help">Pratinjau mengikuti isian di samping sebelum disimpan. Pilihan <strong>Terang/Gelap</strong> di atas hanya berlaku untuk mode <em>Ikuti perangkat</em>.</p>${sample}</div>
  </section>
</form>`;
   const actions = html`<a class="r-btn r-btn--primary" href="${runUrl(dev.workspace, a.app.alias)}" target="_blank" rel="noopener">${icon('chevron-right')} Jalankan</a>`;
   return shell({ dev, section: 'apps', title: 'Tampilan', flash, body, crumbs, actions });
}

interface Posted { fields: Record<string, string>; logo: { data: Buffer; truncated: boolean } | null }

/** the form, multipart (logo file) or urlencoded; the logo is read up to one byte past its limit */
async function readForm(req: FastifyRequest): Promise<Posted> {
   if (!req.isMultipart()) return { fields: (req.body ?? {}) as Record<string, string>, logo: null };
   const fields: Record<string, string> = {};
   let logo: Posted['logo'] = null;
   for await (const part of req.parts({ limits: { fileSize: LOGO_MAX_KB * 1024 + 1, files: 1, fields: 40 }, throwFileSizeLimit: false } as never)) {
      if (part.type === 'file') {
         const data = await part.toBuffer();
         if (part.filename && data.length) logo = { data, truncated: part.file.truncated };
      } else fields[part.fieldname] = String(part.value);
   }
   return { fields, logo };
}

export function registerTheme(app: FastifyInstance, ctx: DesignerContext): void {
   const { pool, send } = ctx;
   const params = (req: FastifyRequest) => req.params as { alias: string };

   async function state(s: DevSession, alias: string) {
      const a = await ctx.findApp(s, alias);
      const def = await loadApp(pool, s.workspace, a.alias);
      if (!def) throw new HttpError(404, 'Aplikasi tidak ditemukan', `Aplikasi "${alias}" tidak ada.`);
      return { a, def };
   }

   app.get('/builder/apps/:alias/theme', async (req, reply) => {
      const s = await ctx.dev(req, reply);
      if (!s) return reply;
      const { a, def } = await state(s, params(req).alias);
      return send(reply, view(s, await takeFlash(pool, s), { app: a, version: def.specHash, form: formOf(def.theme), view: def.theme.mode === 'dark' ? 'dark' : 'light' }));
   });

   // the preview's stylesheet: the theme in the address, scoped to the preview box
   app.get('/builder/apps/:alias/theme/preview.css', async (req, reply) => {
      const s = await ctx.dev(req, reply);
      if (!s) return reply;
      await ctx.findApp(s, params(req).alias);
      reply.header('Cache-Control', 'private, max-age=60');
      return reply.type('text/css; charset=utf-8').send(themeCss(fromQuery(req.query as Record<string, unknown>), '.r-theme-preview'));
   });

   // the contrast figures for the form as it is (the browser replaces the list while the developer types)
   app.get('/builder/apps/:alias/theme/preview', async (req, reply) => {
      const s = await ctx.dev(req, reply);
      if (!s) return reply;
      await ctx.findApp(s, params(req).alias);
      const q = req.query as Record<string, unknown>;
      const t = fromQuery(q);
      t.mode = pick(q.mode, MODES, 'light');
      const problems = checkTheme({ accent: t.accent ?? undefined, accent_dark: t.accentDark ?? undefined, mode: t.mode });
      return reply.type('text/html; charset=utf-8').send(html`${reportList(t)}${problems.map(p => html`<li class="r-theme-report__row r-theme-report__problem">${p}</li>`)}`.value);
   });

   app.post('/builder/apps/:alias/theme', async (req, reply: FastifyReply) => {
      const posted = await readForm(req);
      // the session check reads the CSRF token from the body, which a multipart form only has once read
      (req as { body: unknown }).body = posted.fields;
      const s = await ctx.dev(req, reply);
      if (!s) return reply;
      const { a, def } = await state(s, params(req).alias);
      const b = posted.fields;
      const form: Form = {
         accent: (b.accent ?? '').trim(), accentDark: (b.accent_dark ?? '').trim(),
         mode: pick(b.mode, MODES, 'light'), navigation: pick(b.navigation, NAVS, 'dark'),
         density: pick(b.density, DENSITIES, 'comfortable'), radius: pick(b.radius, RADII, 'medium'),
         logo: b.logo_remove === '1' ? null : def.theme.logo, logoAlt: (b.logo_alt ?? '').trim().slice(0, 120),
      };
      const viewMode = form.mode === 'auto' ? (b.view === 'dark' ? 'dark' : 'light') : form.mode;
      const again = (extra: Partial<ViewArgs>, status: number) => send(reply, view(s, null, { app: a, version: def.specHash, form, view: viewMode, ...extra }), status);
      if (b.version !== def.specHash) return again({ conflict: true }, 409);

      const problems: string[] = [];
      if (b.reset === '1') Object.assign(form, formOf(themeOf({})), { logoAlt: '' });
      else {
         for (const [v, label] of [[form.accent, 'Warna utama'], [form.accentDark, 'Warna utama mode gelap']] as const) {
            if (v && !isHex(v)) problems.push(`${label} harus ditulis #rrggbb, mis. #0f766e.`);
         }
         if (posted.logo) {
            const type = logoType(posted.logo.data);
            if (posted.logo.truncated) problems.push(`Logo terlalu besar: paling besar ${LOGO_MAX_KB} KB.`);
            else if (!type) problems.push('Logo harus berupa gambar PNG, JPEG, atau WebP.');
            else form.logo = { image: `data:${type};base64,${posted.logo.data.toString('base64')}`, alt: form.logoAlt };
         }
      }
      if (problems.length) return again({ problems }, 422);

      const spec = await exportSpec(pool, s.workspace, a.alias) as AppSpec;
      const theme = specOf(form);
      if (theme) spec.theme = theme; else delete spec.theme;
      try {
         await ctx.importText(s, specToYaml(spec, { workspace: s.workspace, exportedBy: ctx.importedBy(s) }), { alias: a.alias, hash: def.specHash });
      } catch (e) {
         if (e instanceof StaleVersion) return again({ conflict: true }, 409);
         if (e instanceof SpecError) return again({ problems: e.problems }, 422);
         throw e;
      }
      await setFlash(pool, s, { kind: 'success', text: b.reset === '1' ? 'Tampilan bawaan dipakai lagi.' : 'Tampilan disimpan. Buka aplikasinya untuk melihat hasilnya.' });
      return reply.redirect(`${appUrl(a.alias)}/theme`, 303);
   });
}
