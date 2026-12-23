import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { attrIf, html, raw, type SafeHtml } from '../engine/html.ts';
import { langName, translationStatus } from '../engine/i18n.ts';
import { loadApp } from '../engine/model.ts';
import { HttpError } from '../engine/runtime.ts';
import { alert, icon } from '../engine/templates.ts';
import { exportSpec, specToYaml } from '../spec/export.ts';
import { SpecError, type AppSpec } from '../spec/import.ts';
import type { DesignerContext } from './designer.ts';
import { setFlash, StaleVersion, takeFlash, type DevSession, type Flash } from './session.ts';
import { appUrl, runUrl, shell } from './views.ts';

// Builder → Terjemahan (Paket B; padanan APEX Translate Application). Every text of the application a user reads,
// with a box for its translation into one language. Saving writes `translations.<lang>` of the spec and imports it
// again (same checks and version history as any change). The languages themselves are set in Properti aplikasi.

const PAGE_SIZE = 50;

interface Row { text: string; translation: string | null }
interface ViewArgs {
   app: { alias: string; name: string }; version: string; primary: string; langs: string[]; lang: string | null;
   rows: Row[]; total: number; done: number; open: boolean; page: number; pages: number;
   problems?: string[]; conflict?: boolean;
}

function view(dev: DevSession, flash: Flash | null, a: ViewArgs): SafeHtml {
   const base = `${appUrl(a.app.alias)}/translations`;
   const crumbs = [{ label: 'Aplikasi', href: '/builder/apps' }, { label: a.app.name, href: appUrl(a.app.alias) }];
   if (!a.lang) {
      const body = html`<div class="r-region"><div class="r-region__header"><h2 class="r-region__title">Belum ada bahasa lain</h2></div>
  <div class="r-region__body r-tr-intro">
    <p>Aplikasi ini hanya dalam bahasa <strong>${langName(a.primary)}</strong>. Untuk menambah bahasa:</p>
    <ol>
      <li>Buka <a href="${appUrl(a.app.alias)}/properties">Properti aplikasi</a>.</li>
      <li>Isi <strong>Bahasa</strong> (YAML), misalnya:<pre class="r-mono">primary: id
available: [id, en]</pre></li>
      <li>Simpan, lalu kembali ke halaman ini.</li>
    </ol>
  </div></div>`;
      return shell({ dev, section: 'apps', title: 'Terjemahan', flash, body, crumbs });
   }
   const qs = (o: Record<string, string | number>) => `${base}?${new URLSearchParams(Object.entries({ lang: a.lang!, ...(a.open ? { open: '1' } : {}), ...o }).map(([k, v]) => [k, String(v)]))}`;
   const percent = a.total ? Math.floor((a.done / a.total) * 100) : 100;
   const picker = html`<form class="r-ir-toolbar" method="get" action="${base}">
      <label class="r-label" for="tr-lang">Bahasa</label>
      <select class="r-input" id="tr-lang" name="lang" data-autosubmit>${a.langs.map(l => html`<option value="${l}"${attrIf('selected', l === a.lang)}>${langName(l)} (${l})</option>`)}</select>
      <label class="r-choice"><input type="checkbox" name="open" value="1"${attrIf('checked', a.open)} data-autosubmit> Hanya yang belum diterjemahkan</label>
      <button type="submit" class="r-btn r-btn--sm" data-autosubmit-fallback>Tampilkan</button>
   </form>`;
   const progress = html`<p class="r-tr-progress" id="tr-progress"><strong>${a.done} dari ${a.total}</strong> teks sudah diterjemahkan ke ${langName(a.lang)} (${percent}%).</p>
      <progress class="r-meter" max="${Math.max(1, a.total)}" value="${a.done}" aria-labelledby="tr-progress"></progress>`;
   const empty = html`<div class="r-empty">${icon('circle-check')}<p class="r-empty__title">${a.open ? 'Semua teks sudah diterjemahkan' : 'Belum ada teks'}</p></div>`;
   const table = html`<div class="r-table-wrap" tabindex="0" role="group" aria-label="Teks dan terjemahannya">
   <table class="r-table r-tr-table">
     <thead><tr><th scope="col">Teks asli (${langName(a.primary)})</th><th scope="col">Terjemahan (${langName(a.lang)})</th></tr></thead>
     <tbody>${a.rows.map((r, i) => html`<tr>
       <td><label for="tr-${i}" class="r-tr-source" lang="${a.primary}">${r.text}</label><input type="hidden" name="k" value="${r.text}"></td>
       <td>${r.text.length > 80 || r.text.includes('\n')
          ? html`<textarea class="r-input r-tr-input" id="tr-${i}" name="t" rows="${Math.min(8, r.text.split('\n').length + 1)}" lang="${a.lang}">${r.translation ?? ''}</textarea>`
          : html`<input class="r-input r-tr-input" id="tr-${i}" name="t" value="${r.translation ?? ''}" lang="${a.lang}" autocomplete="off">`}</td>
     </tr>`)}</tbody>
   </table></div>`;
   const pager = a.pages > 1 ? html`<nav class="r-pagination" aria-label="Halaman daftar teks"><span>Halaman ${a.page} dari ${a.pages}</span>
      ${a.page > 1 ? html`<a class="r-btn r-btn--sm" href="${qs({ p: a.page - 1 })}">${icon('chevron-left')} Sebelumnya</a>` : ''}
      ${a.page < a.pages ? html`<a class="r-btn r-btn--sm" href="${qs({ p: a.page + 1 })}">Berikutnya ${icon('chevron-right')}</a>` : ''}</nav>` : html``;
   const problems = a.conflict
      ? alert('warning', 'Aplikasi sudah diubah developer lain.', html`<p>Isian Anda masih di bawah. Klik <strong>Simpan</strong> lagi untuk menimpa, atau muat ulang halaman ini dulu.</p>`, raw(' tabindex="-1" data-error-summary'))
      : a.problems?.length ? alert('danger', 'Terjemahan tidak disimpan.', html`<ul>${a.problems.map(x => html`<li>${x}</li>`)}</ul>`, raw(' tabindex="-1" data-error-summary')) : html``;
   const body = html`<div class="r-builder-stack">
  <div class="r-region"><div class="r-region__body">${picker}${progress}
    <p class="r-help">Satu terjemahan berlaku untuk teks yang sama di semua tempat. Biarkan kosong untuk memakai teks asli.
      Kode SQL/PL/pgSQL tidak ikut diterjemahkan; pakai <span class="r-mono">rpx_rt.msg('NAMA')</span> dan <strong>Pesan teks</strong> di Properti aplikasi.</p></div></div>
  <form class="r-region" method="post" action="${qs({ p: a.page })}" novalidate aria-labelledby="tr-title">
    <input type="hidden" name="__csrf" value="${dev.csrf}"><input type="hidden" name="version" value="${a.version}">
    <div class="r-region__header"><h2 class="r-region__title" id="tr-title">Teks ${langName(a.lang)}</h2></div>
    <div class="r-region__body r-region__body--flush">${problems}${a.rows.length ? table : empty}</div>
    ${a.rows.length ? html`<div class="r-region__footer">${pager}<button type="submit" class="r-btn r-btn--primary">${icon('save')} Simpan</button></div>` : pager}
  </form></div>`;
   const actions = html`<a class="r-btn r-btn--primary" href="${runUrl(dev.workspace, a.app.alias)}/language?l=${a.lang}" target="_blank" rel="noopener">${icon('chevron-right')} Jalankan dalam ${langName(a.lang)}</a>`;
   return shell({ dev, section: 'apps', title: 'Terjemahan', flash, body, crumbs, actions });
}

export function registerTranslations(app: FastifyInstance, ctx: DesignerContext): void {
   const { pool, send } = ctx;

   async function state(s: DevSession, alias: string, q: Record<string, unknown>) {
      const a = await ctx.findApp(s, alias);
      const def = await loadApp(pool, s.workspace, a.alias);
      if (!def) throw new HttpError(404, 'Aplikasi tidak ditemukan', `Aplikasi "${alias}" tidak ada.`);
      const langs = def.i18n.available.filter(l => l !== def.i18n.primary);
      const lang = typeof q.lang === 'string' && langs.includes(q.lang) ? q.lang : langs[0] ?? null;
      const all = lang ? translationStatus(def, lang) : [];
      const open = q.open === '1';
      const shown = open ? all.filter(r => r.translation === null) : all;
      const pages = Math.max(1, Math.ceil(shown.length / PAGE_SIZE));
      const page = Math.min(pages, Math.max(1, Number.parseInt(String(q.p ?? '1'), 10) || 1));
      return {
         a, def, args: {
            app: a, version: def.specHash, primary: def.i18n.primary, langs, lang, open, page, pages,
            rows: shown.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), total: all.length, done: all.filter(r => r.translation !== null).length,
         } as ViewArgs,
      };
   }
   const params = (req: FastifyRequest) => req.params as { alias: string };

   app.get('/builder/apps/:alias/translations', async (req, reply) => {
      const s = await ctx.dev(req, reply);
      if (!s) return reply;
      const { args } = await state(s, params(req).alias, req.query as Record<string, unknown>);
      return send(reply, view(s, await takeFlash(pool, s), args));
   });

   app.post('/builder/apps/:alias/translations', async (req, reply: FastifyReply) => {
      const s = await ctx.dev(req, reply);
      if (!s) return reply;
      const q = req.query as Record<string, unknown>;
      const { a, args } = await state(s, params(req).alias, q);
      if (!args.lang) return reply.redirect(`${appUrl(a.alias)}/translations`, 303);
      const b = req.body as Record<string, string | string[]>;
      const keys = [b.k ?? []].flat(), values = [b.t ?? []].flat();
      if (keys.length !== values.length || keys.length > PAGE_SIZE) throw new HttpError(400, 'Permintaan tidak valid', 'Isian terjemahan tidak lengkap. Muat ulang halaman lalu ulangi.');
      const typed = new Map(keys.map((k, i) => [k, values[i].replace(/\r\n/g, '\n')]));
      // what was typed stays on screen if saving fails
      const again = (extra: Partial<ViewArgs>, status: number) => send(reply, view(s, null, {
         ...args, rows: args.rows.map(r => ({ text: r.text, translation: typed.has(r.text) ? typed.get(r.text)! || null : r.translation })), ...extra,
      }), status);
      if (b.version !== args.version) return again({ conflict: true }, 409);

      const spec = await exportSpec(pool, s.workspace, a.alias) as AppSpec;
      const known = new Set(translationStatus((await loadApp(pool, s.workspace, a.alias))!, args.lang).map(r => r.text));
      const map = { ...(spec.translations?.[args.lang] ?? {}) };
      let changed = 0;
      for (const [k, v] of typed) {
         if (!known.has(k)) continue;                     // a text that is no longer in the application
         const next = v.trim() ? v : undefined;
         if ((map[k] || undefined) === next) continue;
         if (next === undefined) delete map[k]; else map[k] = next;
         changed++;
      }
      spec.translations = { ...(spec.translations ?? {}), [args.lang]: map };
      try {
         await ctx.importText(s, specToYaml(spec, { workspace: s.workspace, exportedBy: ctx.importedBy(s) }), { alias: a.alias, hash: args.version });
      } catch (e) {
         if (e instanceof StaleVersion) return again({ conflict: true }, 409);
         if (e instanceof SpecError) return again({ problems: e.problems }, 422);
         throw e;
      }
      await setFlash(pool, s, { kind: 'success', text: changed ? `${changed} terjemahan disimpan.` : 'Tidak ada perubahan.' });
      return reply.redirect(`${appUrl(a.alias)}/translations?${new URLSearchParams({ lang: args.lang, ...(args.open ? { open: '1' } : {}), p: String(args.page) })}`, 303);
   });
}
