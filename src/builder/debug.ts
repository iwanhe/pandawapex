import type { FastifyInstance } from 'fastify';
import { html, type SafeHtml } from '../engine/html.ts';
import { HttpError } from '../engine/runtime.ts';
import { icon } from '../engine/templates.ts';
import type { BuilderContext } from './routes.ts';
import { isUuid, setFlash, takeFlash, type DevSession, type Flash } from './session.ts';
import { appUrl, runUrl, shell, time } from './views.ts';

// Debug log of an application (padanan APEX "View Debug"): the requests recorded while a developer had Debug on in the
// developer toolbar of a runtime page, newest first, and the messages of one request.

const KIND_LABEL: Record<string, string> = { show: 'Tampil', accept: 'Kirim', da: 'Dynamic action', grid: 'Simpan grid' };

interface ViewRow { id: string; pageNo: number; kind: string; request: string | null; username: string; at: Date | null; ms: string | null; status: number | null; messages: number }

function pgTime(v: string | null | undefined): Date | null {
   if (!v) return null;
   const d = new Date(v.replace(' ', 'T').replace(/([+-]\d\d)$/, '$1:00'));
   return Number.isNaN(d.getTime()) ? null : d;
}

export function registerDebug(app: FastifyInstance, { pool, send, dev }: BuilderContext): void {
   async function appOf(s: DevSession, alias: string): Promise<{ id: string; name: string; alias: string }> {
      const r = await pool.query('select id, name, alias from rpx.applications where workspace_id = $1 and alias = $2', [s.workspaceId, alias]);
      if (!r.rowCount) throw new HttpError(404, 'Aplikasi tidak ditemukan', 'Aplikasi ini tidak ada di workspace Anda.');
      return r.rows[0];
   }

   app.get('/builder/apps/:alias/debug', async (req, reply) => {
      const s = await dev(req, reply);
      if (!s) return reply;
      const a = await appOf(s, (req.params as { alias: string }).alias);
      const pageQ = (req.query as Record<string, string>).page;
      const page = pageQ && /^\d{1,9}$/.test(pageQ) ? Number(pageQ) : null;
      const r = await pool.query(
         `select v.id, v.page_no, v.kind, v.request, v.username, v.started_at, v.elapsed_ms::text as ms, v.status
               , (select count(*)::int from rpx.debug_messages m where m.page_view_id = v.id) as messages
            from rpx.debug_views v where v.app_id = $1 and ($2::int is null or v.page_no = $2)
           order by v.started_at desc limit 200`, [a.id, page]);
      const rows: ViewRow[] = r.rows.map(x => ({ id: x.id, pageNo: x.page_no, kind: x.kind, request: x.request, username: x.username, at: pgTime(x.started_at), ms: x.ms, status: x.status, messages: x.messages }));
      return send(reply, listView(s, await takeFlash(pool, s), a, rows, page));
   });

   app.get('/builder/apps/:alias/debug/:id', async (req, reply) => {
      const s = await dev(req, reply);
      if (!s) return reply;
      const a = await appOf(s, (req.params as { alias: string }).alias);
      const id = (req.params as { id: string }).id;
      const v = isUuid(id) ? (await pool.query(
         `select id, page_no, kind, request, username, started_at, elapsed_ms::text as ms, status from rpx.debug_views where id = $1 and app_id = $2`, [id, a.id])).rows[0] : undefined;
      if (!v) throw new HttpError(404, 'Log debug tidak ditemukan', 'Log ini sudah dihapus atau milik aplikasi lain.');
      const m = await pool.query(
         `select elapsed_ms::text as ms, component, message from rpx.debug_messages where page_view_id = $1 order by id`, [id]);
      const row: ViewRow = { id: v.id, pageNo: v.page_no, kind: v.kind, request: v.request, username: v.username, at: pgTime(v.started_at), ms: v.ms, status: v.status, messages: m.rowCount ?? 0 };
      return send(reply, detailView(s, a, row, m.rows));
   });

   app.post('/builder/apps/:alias/debug/clear', async (req, reply) => {
      const s = await dev(req, reply);
      if (!s) return reply;
      const a = await appOf(s, (req.params as { alias: string }).alias);
      const r = await pool.query('delete from rpx.debug_views where app_id = $1', [a.id]);
      await setFlash(pool, s, { kind: 'success', text: `${r.rowCount} log debug dihapus.` });
      return reply.redirect(`${appUrl(a.alias)}/debug`, 303);
   });
}

const ms = (v: string | null) => (v === null ? '—' : `${Number(v).toFixed(1)} ms`);

function listView(dev: DevSession, flash: Flash | null, a: { name: string; alias: string }, rows: ViewRow[], page: number | null): SafeHtml {
   const base = appUrl(a.alias);
   const table = rows.length
      ? html`<div class="r-table-wrap" tabindex="0" role="group" aria-label="Log debug ${a.name}">
   <table class="r-table r-table--compact">
     <caption class="r-sr-only">Log debug</caption>
     <thead><tr><th scope="col">Waktu</th><th scope="col" class="r-num">Halaman</th><th scope="col">Jenis</th><th scope="col">Request</th><th scope="col">Pengguna</th><th scope="col" class="r-num">Status</th><th scope="col" class="r-num">Durasi</th><th scope="col" class="r-num">Pesan</th></tr></thead>
     <tbody>${rows.map(r => html`<tr>
       <td><a class="r-cell-link" href="${base}/debug/${r.id}">${time(r.at)}</a></td>
       <td class="r-num">${r.pageNo}</td>
       <td>${KIND_LABEL[r.kind] ?? r.kind}</td>
       <td class="r-mono">${r.request ?? ''}</td>
       <td>${r.username}</td>
       <td class="r-num">${r.status !== null && r.status >= 400 ? html`<span class="r-badge r-badge--danger">${r.status}</span>` : String(r.status ?? '')}</td>
       <td class="r-num">${ms(r.ms)}</td>
       <td class="r-num">${r.messages}</td></tr>`)}</tbody>
   </table></div>`
      : html`<div class="r-empty"><p class="r-empty__title">Belum ada log debug${page !== null ? ` untuk halaman ${page}` : ''}</p>
         <p class="r-help">Jalankan aplikasi dari builder, lalu klik <strong>Debug: mati</strong> di toolbar developer di bawah halaman agar menjadi <strong>Debug: nyala</strong>. Setiap halaman yang dibuka atau dikirim sesudahnya tercatat di sini.</p></div>`;
   const body = html`<section class="r-region" aria-labelledby="dbg-title">
  <div class="r-region__header"><h2 class="r-region__title" id="dbg-title">${page !== null ? `Halaman ${page}` : 'Semua halaman'} (${rows.length}${rows.length === 200 ? '+' : ''})</h2>
    <div class="r-region__actions">${page !== null ? html`<a class="r-btn r-btn--sm" href="${base}/debug">Semua halaman</a>` : ''}</div></div>
  <div class="r-region__body${rows.length ? ' r-region__body--flush' : ''}">${table}</div>
  <div class="r-region__footer"><p class="r-help">Pesan memuat langkah, durasi, dan SQL yang dijalankan, tanpa nilai item. Disimpan paling banyak 500 permintaan terakhir per aplikasi.</p></div>
</section>
${rows.length ? html`<form class="r-region" method="post" action="${base}/debug/clear">
  <input type="hidden" name="__csrf" value="${dev.csrf}">
  <div class="r-region__body"><button type="submit" class="r-btn r-btn--danger r-btn--sm">${icon('trash-2')} Hapus semua log debug aplikasi ini</button></div>
</form>` : ''}`;
   const actions = html`<a class="r-btn" href="${runUrl(dev.workspace, a.alias)}${page !== null ? `/${page}` : ''}">${icon('chevron-right')} Jalankan</a>`;
   return shell({ dev, section: 'apps', title: 'Log debug', crumbs: [{ label: 'Aplikasi', href: '/builder/apps' }, { label: a.name, href: base }], actions, flash, body });
}

function detailView(dev: DevSession, a: { name: string; alias: string }, v: ViewRow, msgs: { ms: string; component: string | null; message: string }[]): SafeHtml {
   const base = appUrl(a.alias);
   const body = html`<section class="r-region" aria-labelledby="dbg-facts">
  <div class="r-region__header"><h2 class="r-region__title" id="dbg-facts">Permintaan</h2></div>
  <div class="r-region__body"><dl class="r-facts">
    <div><dt>Waktu</dt><dd>${time(v.at)}</dd></div>
    <div><dt>Halaman</dt><dd><a href="${base}/pages/${v.pageNo}">${v.pageNo}</a></dd></div>
    <div><dt>Jenis</dt><dd>${KIND_LABEL[v.kind] ?? v.kind}${v.request ? html` <span class="r-mono">${v.request}</span>` : ''}</dd></div>
    <div><dt>Pengguna</dt><dd>${v.username}</dd></div>
    <div><dt>Status</dt><dd>${String(v.status ?? '—')}</dd></div>
    <div><dt>Durasi</dt><dd>${ms(v.ms)}</dd></div>
  </dl></div>
</section>
<section class="r-region" aria-labelledby="dbg-msgs">
  <div class="r-region__header"><h2 class="r-region__title" id="dbg-msgs">Pesan (${msgs.length})</h2></div>
  <div class="r-region__body r-region__body--flush"><div class="r-table-wrap" tabindex="0" role="group" aria-label="Pesan debug">
    <table class="r-table r-table--compact r-debug">
      <thead><tr><th scope="col" class="r-num">ms</th><th scope="col">Komponen</th><th scope="col">Pesan</th></tr></thead>
      <tbody>${msgs.map(m => html`<tr><td class="r-num r-mono">${Number(m.ms).toFixed(1)}</td><td class="r-mono">${m.component ?? ''}</td><td><pre class="r-debug__msg">${m.message}</pre></td></tr>`)}</tbody>
    </table></div></div>
</section>`;
   const actions = html`<a class="r-btn" href="${base}/debug?page=${v.pageNo}">${icon('chevron-left')} Log halaman ${v.pageNo}</a>`;
   return shell({ dev, section: 'apps', title: `Debug halaman ${v.pageNo}`, crumbs: [{ label: 'Aplikasi', href: '/builder/apps' }, { label: a.name, href: base }, { label: 'Log debug', href: `${base}/debug` }], actions, flash: null, body });
}
