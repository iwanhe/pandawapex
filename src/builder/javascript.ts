import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { html, raw, type SafeHtml } from '../engine/html.ts';
import { HttpError } from '../engine/runtime.ts';
import { alert, icon } from '../engine/templates.ts';
import { exportSpec, specToYaml } from '../spec/export.ts';
import { JAVASCRIPT_MAX, jsFunctions, SpecError, type AppSpec } from '../spec/import.ts';
import type { DesignerContext } from './designer.ts';
import { setFlash, StaleVersion, takeFlash, type DevSession, type Flash } from './session.ts';
import { appUrl, runUrl, shell } from './views.ts';

// Builder → JavaScript (padanan APEX Static Application Files + "Function and Global Variable Declaration"). One
// JavaScript file per application, kept in the spec (`javascript:`) and served from the engine's own origin as
// /r/<ws>/<alias>/app.js after rpx.js, so CSP script-src 'self' stays as it is. The file registers functions with
// rpx.define(name, fn); the "execute_javascript" action of a dynamic action calls them by name.

const SAMPLE = `// Fungsi untuk aksi dynamic action "Jalankan fungsi JavaScript".
rpx.define('hitung_total', (ctx) => {
  const qty = Number(ctx.get('P4_QTY') || 0);
  const harga = Number(ctx.get('P4_HARGA') || 0);
  ctx.set('P4_TOTAL', String(qty * harga));
});`;

interface Use { page: number; da: string }
interface ViewArgs {
   app: { alias: string; name: string }; version: string; text: string; saved: string | null;
   uses: Map<string, Use[]>; problems?: string[]; conflict?: boolean;
}

/** where each function is called: page and dynamic action */
function usesOf(spec: AppSpec): Map<string, Use[]> {
   const out = new Map<string, Use[]>();
   for (const p of spec.pages) {
      for (const da of p.dynamic_actions ?? []) {
         for (const a of [...da.actions ?? [], ...da.else ?? []]) {
            if (a.action !== 'execute_javascript' || !a.function) continue;
            const list = out.get(a.function) ?? [];
            if (!list.some(u => u.page === p.page && u.da === da.name)) list.push({ page: p.page, da: da.name });
            out.set(a.function, list);
         }
      }
   }
   return out;
}

function view(dev: DevSession, flash: Flash | null, a: ViewArgs): SafeHtml {
   const base = `${appUrl(a.app.alias)}/javascript`;
   const crumbs = [{ label: 'Aplikasi', href: '/builder/apps' }, { label: a.app.name, href: appUrl(a.app.alias) }];
   const problems = a.conflict
      ? alert('warning', 'Aplikasi sudah diubah developer lain.', html`<p>Isian Anda masih di bawah. Klik <strong>Simpan</strong> lagi untuk menimpa, atau muat ulang halaman ini dulu.</p>`, raw(' tabindex="-1" data-error-summary'))
      : a.problems?.length ? alert('danger', 'JavaScript tidak disimpan.', html`<ul>${a.problems.map(x => html`<li>${x}</li>`)}</ul>`, raw(' tabindex="-1" data-error-summary')) : html``;
   const defined = jsFunctions(a.saved ?? undefined);
   const fnRows = defined.map(n => {
      const uses = a.uses.get(n) ?? [];
      return html`<tr><th scope="row" class="r-mono">${n}</th><td>${uses.length
         ? html`${uses.map((u, i) => html`${i ? ', ' : ''}<a href="${appUrl(a.app.alias)}/pages/${u.page}">halaman ${u.page}</a> (${u.da})`)}`
         : html`<span class="r-muted">belum dipakai</span>`}</td></tr>`;
   });
   const rows = Math.min(30, Math.max(12, a.text.split('\n').length + 2));
   const body = html`<form class="r-region" method="post" action="${base}" enctype="multipart/form-data" novalidate aria-labelledby="js-title">
  <input type="hidden" name="__csrf" value="${dev.csrf}"><input type="hidden" name="version" value="${a.version}">
  <div class="r-region__header"><h2 class="r-region__title" id="js-title">File JavaScript aplikasi</h2></div>
  <div class="r-region__body r-builder-stack">
    ${problems}
    <p>Dimuat di setiap halaman aplikasi, sesudah skrip pandawapex. Daftarkan fungsi dengan
      <span class="r-mono">rpx.define('nama', (ctx) =&gt; { … })</span>, lalu panggil dari dynamic action dengan aksi
      <strong>Jalankan fungsi JavaScript</strong>. Kode ini terlihat oleh semua pengguna aplikasi: jangan taruh kata sandi
      atau kunci API di sini.</p>
    <div class="r-form">
      <div class="r-field r-col-12"><label class="r-label" for="js-text">Isi file</label>
        <textarea class="r-input r-mono r-prop-code" id="js-text" name="javascript" rows="${rows}" spellcheck="false" aria-describedby="js-text-help" placeholder="${SAMPLE}">${a.text}</textarea>
        <p class="r-help" id="js-text-help">Paling besar ${JAVASCRIPT_MAX / 1024} KB. Diperiksa tata bahasanya saat disimpan (tidak dijalankan di server). Kosongkan lalu <strong>Simpan</strong> untuk menghapus file.</p></div>
      <div class="r-field r-col-12"><label class="r-label" for="js-file">Atau unggah file .js</label>
        <input class="r-input" type="file" id="js-file" name="file" accept=".js,text/javascript" aria-describedby="js-file-help">
        <p class="r-help" id="js-file-help">Bila dipilih, isinya menggantikan isi kotak di atas.</p></div>
    </div>
  </div>
  <div class="r-region__footer">
    <button type="submit" class="r-btn r-btn--primary">${icon('save')} Simpan</button>
    ${a.saved ? html`<a class="r-btn" href="${base}/download" download>${icon('download')} Unduh ${a.app.alias}.js</a>` : ''}
  </div>
</form>
<section class="r-region" aria-labelledby="js-fns-title">
  <div class="r-region__header"><h2 class="r-region__title" id="js-fns-title">Fungsi terdaftar</h2></div>
  <div class="r-region__body">${defined.length
     ? html`<div class="r-table-wrap"><table class="r-table"><thead><tr><th scope="col">Fungsi</th><th scope="col">Dipakai di</th></tr></thead><tbody>${fnRows}</tbody></table></div>`
     : html`<p class="r-muted">Belum ada fungsi yang didaftarkan dengan <span class="r-mono">rpx.define</span>.</p>`}
    <h3 class="r-theme__sub">Isi <span class="r-mono">ctx</span></h3>
    <ul>
      <li><span class="r-mono">ctx.get('P4_QTY')</span>, <span class="r-mono">ctx.set('P4_TOTAL', '10')</span>: membaca dan mengisi item di layar (mengisi item juga menjalankan dynamic action <em>Item berubah</em>-nya)</li>
      <li><span class="r-mono">ctx.items</span>, <span class="r-mono">ctx.regions</span>: item dan region yang dipilih di aksi; <span class="r-mono">ctx.element</span>: elemen yang memicu</li>
      <li><span class="r-mono">ctx.refresh('static_id')</span>, <span class="r-mono">ctx.trigger('nama-event', data)</span>, <span class="r-mono">ctx.announce('teks')</span> (dibacakan pembaca layar)</li>
      <li><span class="r-mono">ctx.data</span>: data dari event buatan sendiri, atau <span class="r-mono">{ region }</span> untuk <em>Region selesai dimuat ulang</em></li>
      <li>Kembalikan <span class="r-mono">false</span> untuk menghentikan aksi berikutnya. Fungsi <span class="r-mono">async</span> ditunggu sampai selesai.</li>
    </ul>
  </div>
</section>`;
   const actions = html`<a class="r-btn r-btn--primary" href="${runUrl(dev.workspace, a.app.alias)}" target="_blank" rel="noopener">${icon('chevron-right')} Jalankan</a>`;
   return shell({ dev, section: 'apps', title: 'JavaScript', flash, body, crumbs, actions });
}

interface Posted { fields: Record<string, string>; file: { data: Buffer; truncated: boolean } | null }

async function readForm(req: FastifyRequest): Promise<Posted> {
   if (!req.isMultipart()) return { fields: (req.body ?? {}) as Record<string, string>, file: null };
   const fields: Record<string, string> = {};
   let file: Posted['file'] = null;
   for await (const part of req.parts({ limits: { fileSize: JAVASCRIPT_MAX + 1, fieldSize: JAVASCRIPT_MAX * 4 + 1024, files: 1, fields: 10 }, throwFileSizeLimit: false } as never)) {
      if (part.type === 'file') {
         const data = await part.toBuffer();
         if (part.filename && data.length) file = { data, truncated: part.file.truncated };
      } else fields[part.fieldname] = String(part.value);
   }
   return { fields, file };
}

const lf = (s: string) => s.replace(/\r\n?/g, '\n');

export function registerJavascript(app: FastifyInstance, ctx: DesignerContext): void {
   const { pool, send } = ctx;
   const params = (req: FastifyRequest) => req.params as { alias: string };

   async function state(s: DevSession, alias: string) {
      const a = await ctx.findApp(s, alias);
      const spec = await exportSpec(pool, s.workspace, a.alias) as AppSpec | null;
      if (!spec) throw new HttpError(404, 'Aplikasi tidak ditemukan', `Aplikasi "${alias}" tidak ada.`);
      const v = await pool.query('select spec_hash from rpx.applications where id = $1', [a.id]);
      return { a, spec, version: v.rows[0].spec_hash as string };
   }

   app.get('/builder/apps/:alias/javascript', async (req, reply) => {
      const s = await ctx.dev(req, reply);
      if (!s) return reply;
      const { a, spec, version } = await state(s, params(req).alias);
      return send(reply, view(s, await takeFlash(pool, s), {
         app: a, version, text: spec.javascript ?? '', saved: spec.javascript ?? null, uses: usesOf(spec),
      }));
   });

   app.get('/builder/apps/:alias/javascript/download', async (req, reply) => {
      const s = await ctx.dev(req, reply);
      if (!s) return reply;
      const { a, spec } = await state(s, params(req).alias);
      if (!spec.javascript) throw new HttpError(404, 'File tidak ada', 'Aplikasi ini belum punya file JavaScript.');
      reply.header('Content-Disposition', `attachment; filename="${a.alias}.js"`);
      return reply.type('text/javascript; charset=utf-8').send(spec.javascript);
   });

   app.post('/builder/apps/:alias/javascript', async (req, reply: FastifyReply) => {
      const posted = await readForm(req);
      (req as { body: unknown }).body = posted.fields;
      const s = await ctx.dev(req, reply);
      if (!s) return reply;
      const { a, spec, version } = await state(s, params(req).alias);
      const b = posted.fields;
      let text = lf(b.javascript ?? '');
      const problems: string[] = [];
      if (posted.file) {
         if (posted.file.truncated) problems.push(`File terlalu besar: paling besar ${JAVASCRIPT_MAX / 1024} KB.`);
         else {
            try { text = lf(new TextDecoder('utf-8', { fatal: true }).decode(posted.file.data)).replace(/^\uFEFF/, ''); }
            catch { problems.push('File harus berupa teks UTF-8.'); }
         }
      }
      const again = (extra: Partial<ViewArgs>, status: number) => send(reply, view(s, null, {
         app: a, version, text, saved: spec.javascript ?? null, uses: usesOf(spec), ...extra,
      }), status);
      if (b.version !== version) return again({ conflict: true }, 409);
      if (problems.length) return again({ problems }, 422);

      if (text.trim()) spec.javascript = text.endsWith('\n') ? text : `${text}\n`; else delete spec.javascript;
      try {
         await ctx.importText(s, specToYaml(spec, { workspace: s.workspace, exportedBy: ctx.importedBy(s) }), { alias: a.alias, hash: version });
      } catch (e) {
         if (e instanceof StaleVersion) return again({ conflict: true }, 409);
         if (e instanceof SpecError) return again({ problems: e.problems }, 422);
         throw e;
      }
      const n = jsFunctions(spec.javascript).length;
      await setFlash(pool, s, { kind: 'success', text: spec.javascript ? `JavaScript disimpan: ${n} fungsi terdaftar.` : 'File JavaScript dihapus.' });
      return reply.redirect(`${appUrl(a.alias)}/javascript`, 303);
   });
}
