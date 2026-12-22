import type { FastifyInstance } from 'fastify';
import { activityDays } from '../engine/activity.ts';
import { attrIf, html, type SafeHtml } from '../engine/html.ts';
import { HttpError } from '../engine/runtime.ts';
import { icon } from '../engine/templates.ts';
import type { BuilderContext } from './routes.ts';
import type { DevSession } from './session.ts';
import { appUrl, runUrl, shell, time } from './views.ts';

// Activity of an application (padanan APEX "Monitor Activity"): every request of every user, recorded by the engine
// (activity.ts). Summary, per page, per user, and the latest requests, for a period, a page, a user, or failures only.

const KIND_LABEL: Record<string, string> = { show: 'Tampil', accept: 'Kirim', da: 'Dynamic action', grid: 'Simpan grid', download: 'Unduh' };
const PERIODS: Record<string, { label: string; hours: number }> = {
   '24j': { label: '24 jam terakhir', hours: 24 }, '7h': { label: '7 hari terakhir', hours: 168 }, '30h': { label: '30 hari terakhir', hours: 720 },
};
const PAGE_SIZE = 50;
const INT = new Intl.NumberFormat('id-ID');
const ms = (v: number | null) => (v === null ? '—' : `${INT.format(Math.round(v))} ms`);

interface Filter { period: string; page: number | null; user: string | null; failed: boolean; p: number }

function readFilter(q: Record<string, string>): Filter {
   const period = PERIODS[q.periode] ? q.periode : '7h';
   const page = q.halaman && /^\d{1,9}$/.test(q.halaman) ? Number(q.halaman) : null;
   const user = q.pengguna?.trim() ? q.pengguna.trim().slice(0, 100) : null;
   const p = Math.max(1, Math.min(1000, Number.parseInt(q.p ?? '1', 10) || 1));
   return { period, page, user, failed: q.gagal === '1', p };
}

export function registerActivity(app: FastifyInstance, { pool, send, dev }: BuilderContext): void {
   app.get('/builder/apps/:alias/activity', async (req, reply) => {
      const s = await dev(req, reply);
      if (!s) return reply;
      const alias = (req.params as { alias: string }).alias;
      const a = (await pool.query('select id, name, alias from rpx.applications where workspace_id = $1 and alias = $2', [s.workspaceId, alias])).rows[0];
      if (!a) throw new HttpError(404, 'Aplikasi tidak ditemukan', 'Aplikasi ini tidak ada di workspace Anda.');
      const f = readFilter(req.query as Record<string, string>);
      // every query reads the same rows: this application, the period, and the chosen page / user / failures
      const where = `l.app_id = $1 and l.at >= now() - make_interval(hours => $2) and ($3::int is null or l.page_no = $3)
                     and ($4::text is null or l.username = $4) and (not $5 or l.status >= 400)`;
      const args = [a.id, PERIODS[f.period]!.hours, f.page, f.user, f.failed];
      const sum = (await pool.query(
         `select count(*)::int as n, count(distinct l.username)::int as users, count(distinct l.session_hash)::int as sessions
               , avg(l.elapsed_ms)::float8 as avg, (percentile_cont(0.95) within group (order by l.elapsed_ms))::float8 as p95
               , count(*) filter (where l.status >= 400)::int as failed, count(*) filter (where l.status >= 500)::int as errors
            from rpx.activity_log l where ${where}`, args)).rows[0];
      const pages = (await pool.query(
         `select l.page_no, p.name, count(*)::int as n, count(distinct l.username)::int as users, avg(l.elapsed_ms)::float8 as avg
               , max(l.elapsed_ms)::float8 as max, count(*) filter (where l.status >= 400)::int as failed
            from rpx.activity_log l left join rpx.pages p on p.app_id = l.app_id and p.page_no = l.page_no
           where ${where} group by l.page_no, p.name order by 3 desc, 1 limit 50`, args)).rows;
      const users = (await pool.query(
         `select coalesce(l.username, '') as username, count(*)::int as n, count(distinct l.page_no)::int as pages
               , extract(epoch from max(l.at)) * 1000 as last, count(*) filter (where l.status >= 400)::int as failed
            from rpx.activity_log l where ${where} group by 1 order by 2 desc, 1 limit 50`, args)).rows;
      const recent = (await pool.query(
         `select extract(epoch from l.at) * 1000 as at, l.page_no, l.kind, l.request, l.username, l.status, l.elapsed_ms::float8 as ms, l.error
            from rpx.activity_log l where ${where} order by l.at desc, l.id desc limit $6 offset $7`,
         [...args, PAGE_SIZE + 1, (f.p - 1) * PAGE_SIZE])).rows;
      const pageList = (await pool.query('select page_no, name from rpx.pages where app_id = $1 order by page_no', [a.id])).rows;
      return send(reply, activityView(s, a, f, { sum, pages, users, recent, pageList }));
   });
}

interface Data {
   sum: { n: number; users: number; sessions: number; avg: number | null; p95: number | null; failed: number; errors: number };
   pages: { page_no: number; name: string | null; n: number; users: number; avg: number; max: number; failed: number }[];
   users: { username: string; n: number; pages: number; last: number; failed: number }[];
   recent: { at: number; page_no: number; kind: string; request: string | null; username: string | null; status: number; ms: number; error: string | null }[];
   pageList: { page_no: number; name: string }[];
}

function activityView(dev: DevSession, a: { name: string; alias: string }, f: Filter, d: Data): SafeHtml {
   const base = `${appUrl(a.alias)}/activity`;
   const link = (over: Partial<Filter>) => {
      const x = { ...f, p: 1, ...over };
      const q = new URLSearchParams();
      if (x.period !== '7h') q.set('periode', x.period);
      if (x.page !== null) q.set('halaman', String(x.page));
      if (x.user !== null) q.set('pengguna', x.user);
      if (x.failed) q.set('gagal', '1');
      if (x.p > 1) q.set('p', String(x.p));
      const s = q.toString();
      return `${base}${s ? `?${s}` : ''}`;
   };
   const stat = (label: string, value: string, hint: string) =>
      html`<div class="r-card"><p class="r-card__meta"><span>${label}</span></p><p class="r-stat">${value}</p><p class="r-help">${hint}</p></div>`;
   const pct = d.sum.n ? `${((d.sum.failed / d.sum.n) * 100).toLocaleString('id-ID', { maximumFractionDigits: 1 })}% dari permintaan` : 'tidak ada permintaan';
   const status = (n: number) => n >= 400 ? html`<span class="r-badge r-badge--${n >= 500 ? 'danger' : 'warning'}">${n}</span>` : html`${n}`;
   const scope = [PERIODS[f.period]!.label, f.page !== null ? `halaman ${f.page}` : null, f.user !== null ? `pengguna ${f.user}` : null, f.failed ? 'hanya yang gagal' : null].filter(Boolean).join(', ');

   const filter = html`<form class="r-region" method="get" action="${base}" aria-labelledby="act-filter">
  <div class="r-region__header"><h2 class="r-region__title" id="act-filter">Saring</h2></div>
  <div class="r-region__body"><div class="r-form">
    <div class="r-field r-col-3"><label class="r-label" for="periode">Periode</label>
      <select class="r-input" id="periode" name="periode">${Object.entries(PERIODS).map(([k, v]) => html`<option value="${k}"${attrIf('selected', k === f.period)}>${v.label}</option>`)}</select></div>
    <div class="r-field r-col-3"><label class="r-label" for="halaman">Halaman</label>
      <select class="r-input" id="halaman" name="halaman"><option value="">Semua halaman</option>${d.pageList.map(p => html`<option value="${p.page_no}"${attrIf('selected', p.page_no === f.page)}>${p.page_no} · ${p.name}</option>`)}</select></div>
    <div class="r-field r-col-3"><label class="r-label" for="pengguna">Pengguna</label>
      <input class="r-input" id="pengguna" name="pengguna" value="${f.user ?? ''}" autocomplete="off" spellcheck="false"></div>
    <div class="r-field r-col-3 r-field--check"><label class="r-choice"><input type="checkbox" name="gagal" value="1"${attrIf('checked', f.failed)}> Hanya yang gagal (status 400 ke atas)</label></div>
  </div></div>
  <div class="r-region__footer"><button type="submit" class="r-btn r-btn--primary">${icon('search')} Terapkan</button> <a class="r-btn r-btn--ghost" href="${base}">Atur ulang</a></div>
</form>`;

   const stats = html`<div class="r-cards r-cards--stats" role="group" aria-label="Ringkasan aktivitas: ${scope}">
  ${stat('Permintaan', INT.format(d.sum.n), scope)}
  ${stat('Pengguna', INT.format(d.sum.users), `${INT.format(d.sum.sessions)} sesi`)}
  ${stat('Rata-rata durasi', ms(d.sum.avg), `95% di bawah ${ms(d.sum.p95)}`)}
  ${stat('Gagal', INT.format(d.sum.failed), `${pct}; ${INT.format(d.sum.errors)} kesalahan server`)}
</div>`;

   const empty = (what: string) => html`<div class="r-empty"><p class="r-empty__title">Belum ada ${what}</p>
      <p class="r-help">Setiap halaman yang dibuka atau dikirim pengguna aplikasi tercatat di sini. Ubah saringan bila perlu.</p></div>`;
   const table = (id: string, label: string, head: SafeHtml, rows: SafeHtml[], what: string) => rows.length
      ? html`<div class="r-table-wrap" tabindex="0" role="group" aria-label="${label}"><table class="r-table r-table--compact" id="${id}">
          <caption class="r-sr-only">${label}</caption><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>`
      : empty(what);
   const region = (id: string, title: string, content: SafeHtml, flush: boolean, footer?: SafeHtml) => html`<section class="r-region" aria-labelledby="${id}-title">
  <div class="r-region__header"><h2 class="r-region__title" id="${id}-title">${title}</h2></div>
  <div class="r-region__body${flush ? ' r-region__body--flush' : ''}">${content}</div>${footer ? html`<div class="r-region__footer">${footer}</div>` : ''}
</section>`;

   const perPage = table('act-pages', 'Aktivitas per halaman',
      html`<th scope="col">Halaman</th><th scope="col" class="r-num">Permintaan</th><th scope="col" class="r-num">Pengguna</th><th scope="col" class="r-num">Rata-rata</th><th scope="col" class="r-num">Terlama</th><th scope="col" class="r-num">Gagal</th>`,
      d.pages.map(r => html`<tr><td><a class="r-cell-link" href="${link({ page: r.page_no })}">${r.page_no}${r.name ? ` · ${r.name}` : ''}</a></td>
         <td class="r-num">${INT.format(r.n)}</td><td class="r-num">${INT.format(r.users)}</td><td class="r-num">${ms(r.avg)}</td><td class="r-num">${ms(r.max)}</td>
         <td class="r-num">${r.failed ? html`<a href="${link({ page: r.page_no, failed: true })}">${INT.format(r.failed)}</a>` : '0'}</td></tr>`), 'aktivitas');
   const perUser = table('act-users', 'Aktivitas per pengguna',
      html`<th scope="col">Pengguna</th><th scope="col" class="r-num">Permintaan</th><th scope="col" class="r-num">Halaman</th><th scope="col">Terakhir</th><th scope="col" class="r-num">Gagal</th>`,
      d.users.map(r => html`<tr><td>${r.username ? html`<a class="r-cell-link" href="${link({ user: r.username })}">${r.username}</a>` : html`<span class="r-muted">(belum masuk)</span>`}</td>
         <td class="r-num">${INT.format(r.n)}</td><td class="r-num">${INT.format(r.pages)}</td><td>${time(new Date(Number(r.last)))}</td>
         <td class="r-num">${INT.format(r.failed)}</td></tr>`), 'aktivitas');
   const shown = d.recent.slice(0, PAGE_SIZE);
   const more = d.recent.length > PAGE_SIZE;
   const latest = table('act-recent', 'Permintaan terbaru',
      html`<th scope="col">Waktu</th><th scope="col" class="r-num">Halaman</th><th scope="col">Jenis</th><th scope="col">Pengguna</th><th scope="col" class="r-num">Status</th><th scope="col" class="r-num">Durasi</th><th scope="col">Keterangan</th>`,
      shown.map(r => html`<tr><td>${time(new Date(Number(r.at)))}</td><td class="r-num">${r.page_no}</td>
         <td>${KIND_LABEL[r.kind] ?? r.kind}${r.request ? html` <span class="r-mono r-muted">${r.request}</span>` : ''}</td>
         <td>${r.username ?? ''}</td><td class="r-num">${status(r.status)}</td><td class="r-num">${ms(r.ms)}</td><td class="r-act__error">${r.error ?? ''}</td></tr>`), 'permintaan');
   const paging = f.p > 1 || more ? html`<nav class="r-pagination" aria-label="Halaman permintaan terbaru">
      <span>Permintaan ${(f.p - 1) * PAGE_SIZE + 1}–${(f.p - 1) * PAGE_SIZE + shown.length}</span>
      <span class="r-pagination__nav">${f.p > 1 ? html`<a class="r-btn r-btn--sm" href="${link({ p: f.p - 1 })}#act-recent-title">Sebelumnya</a>` : ''}
      ${more ? html`<a class="r-btn r-btn--sm" href="${link({ p: f.p + 1 })}#act-recent-title">Berikutnya</a>` : ''}</span></nav>` : undefined;

   const days = activityDays();
   const body = html`${filter}${stats}
<div class="r-row"><div class="r-col-7">${region('act-p', 'Per halaman', perPage, d.pages.length > 0)}</div><div class="r-col-5">${region('act-u', 'Per pengguna', perUser, d.users.length > 0)}</div></div>
${region('act-recent', 'Permintaan terbaru', latest, shown.length > 0, paging)}
<p class="r-help">Dicatat untuk setiap pengguna: halaman, jenis permintaan, status, dan durasi. Nilai isian tidak pernah dicatat.
  Disimpan ${days} hari (pengaturan <span class="r-mono">RPX_ACTIVITY_DAYS</span>). Untuk melihat langkah dan SQL satu permintaan, pakai <a href="${appUrl(a.alias)}/debug">log debug</a>.</p>`;
   const actions = html`<a class="r-btn" href="${runUrl(dev.workspace, a.alias)}">${icon('chevron-right')} Jalankan</a>`;
   return shell({ dev, section: 'apps', title: 'Aktivitas', crumbs: [{ label: 'Aplikasi', href: '/builder/apps' }, { label: a.name, href: appUrl(a.alias) }], actions, flash: null, body });
}
