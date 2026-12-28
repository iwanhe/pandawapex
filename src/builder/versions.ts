import { createHash, randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import YAML from 'yaml';
import { attrIf, html, type SafeHtml } from '../engine/html.ts';
import { HttpError } from '../engine/runtime.ts';
import { alert, icon } from '../engine/templates.ts';
import type { DesignerContext } from './designer.ts';
import { pgTime } from './routes.ts';
import type { DevSession } from './session.ts';
import { exportSpec, specYamlBody } from '../spec/export.ts';
import { importSpec } from '../spec/import.ts';
import { diffLines, hunks, splitLines, summarize, tidy, unifiedText, type Change, type Hunk } from './spec-diff.ts';
import { appUrl, shell, time, when } from './views.ts';

// Bandingkan versi (diff antar versi spec): two entries of an application's import history (rpx.app_versions) side by
// side as a line diff, with a summary of the pages and components that changed. Read-only.

const INT = new Intl.NumberFormat('id-ID');
/** how many versions the choice lists offer, and how many diff lines are drawn (the .diff download has them all) */
export const VERSION_CHOICES = 100, MAX_ROWS = 3000, MAX_CHANGES = 300;

interface Ver { id: string; at: Date; by: string; hash: string }
type Mode = 'tidy' | 'raw';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function registerVersions(app: FastifyInstance, ctx: DesignerContext): void {
   const { pool, send } = ctx;

   app.get('/builder/apps/:alias/versions/diff', async (req, reply) => {
      const s = await ctx.dev(req, reply);
      if (!s) return reply;
      const a = await ctx.findApp(s, (req.params as { alias: string }).alias);
      const q = req.query as Record<string, unknown>;
      const vs: Ver[] = (await pool.query(
         `select id, imported_at, imported_by, spec_hash from rpx.app_versions where app_id = $1
           order by imported_at desc, id desc limit ${VERSION_CHOICES}`, [a.id])).rows
         .map(x => ({ id: x.id, at: pgTime(x.imported_at)!, by: x.imported_by, hash: x.spec_hash }));
      const mode: Mode = q.mode === 'raw' ? 'raw' : 'tidy';
      const all = q.ctx === 'all';

      // defaults: the active version against the one before it; a chosen "to" without "from" gets the one before it
      const pick = async (v: unknown, name: string): Promise<string | null> => {
         if (v === undefined || v === '') return null;
         if (typeof v !== 'string' || !UUID_RE.test(v)) throw new HttpError(404, 'Versi tidak ditemukan', `Versi ${name} tidak ada di riwayat aplikasi ini.`);
         const r = await pool.query('select 1 from rpx.app_versions where id = $1 and app_id = $2', [v, a.id]);
         if (!r.rowCount) throw new HttpError(404, 'Versi tidak ditemukan', `Versi ${name} tidak ada di riwayat aplikasi ini.`);
         return v;
      };
      let to = await pick(q.to, 'baru'), from = await pick(q.from, 'lama');
      if (!to) to = vs[0]?.id ?? null;
      if (!from && to) {
         const r = await pool.query(
            `select id from rpx.app_versions where app_id = $1 and (imported_at, id) < (select imported_at, id from rpx.app_versions where id = $2)
              order by imported_at desc, id desc limit 1`, [a.id, to]);
         from = r.rows[0]?.id ?? null;
      }
      if (!from || !to) return send(reply, diffView(s, a, vs, null));

      const texts = await pool.query('select id, spec, imported_at, imported_by from rpx.app_versions where id = any($1)', [[from, to]]);
      const row = (id: string) => texts.rows.find(x => x.id === id)!;
      const fa = row(from), fb = row(to);
      // "dirapikan": both versions in the exact form Ekspor writes (defaults dropped or filled the same way); a version this
      // engine can no longer import falls back to a parse-and-write tidy, and the page says so
      const ca = mode === 'tidy' ? await canonical(pool, s.workspace, a.alias, fa.spec) : null;
      const cb = mode === 'tidy' ? await canonical(pool, s.workspace, a.alias, fb.spec) : null;
      const ta = mode === 'tidy' ? ca ?? tidy(fa.spec) : { text: fa.spec as string, doc: null };
      const tb = mode === 'tidy' ? cb ?? tidy(fb.spec) : { text: fb.spec as string, doc: null };
      const ops = diffLines(splitLines(ta.text), splitLines(tb.text));
      const hs = hunks(ops, all ? Infinity : 3);
      const label = (r: { imported_at: string }) => `${a.alias} ${stamp(r.imported_at)}`;

      if (q.format === 'diff') {
         return reply.type('text/x-diff; charset=utf-8')
            .header('Content-Disposition', `attachment; filename="${a.alias}-${stamp(fa.imported_at)}-${stamp(fb.imported_at)}.diff"`)
            .send(unifiedText(hs, label(fa), label(fb)));
      }
      const sa = (ca ?? tidy(fa.spec)).doc, sb = (cb ?? tidy(fb.spec)).doc;
      return send(reply, diffView(s, a, vs, {
         from, to, mode, all, hunks: hs,
         added: ops.filter(o => o.t === '+').length, removed: ops.filter(o => o.t === '-').length,
         changes: sa && sb ? summarize(sa, sb) : null,
         older: pgTime(fa.imported_at)! > pgTime(fb.imported_at)!,
         rough: mode === 'tidy' && (!ca || !cb),
      }));
   });
}

/** canonical forms by workspace, alias and text hash; a version's text never changes, so they stay valid */
const CANON = new Map<string, { text: string; doc: Record<string, unknown> } | null>();
const CANON_MAX = 64;

/**
 * A stored spec text in the form Ekspor writes: imported as a temporary application inside a transaction, exported, and
 * rolled back, so nothing is kept and the real application is not touched (or locked). Null when this engine cannot
 * import the text any more (e.g. a table it names is gone).
 */
export async function canonical(pool: pg.Pool, workspace: string, alias: string, text: string): Promise<{ text: string; doc: Record<string, unknown> } | null> {
   const key = `${workspace}\u0000${alias}\u0000${createHash('sha256').update(text).digest('hex')}`;
   if (CANON.has(key)) return CANON.get(key)!;
   let out: { text: string; doc: Record<string, unknown> } | null = null;
   const c = await pool.connect();
   try {
      await c.query('begin');
      await c.query(`set local statement_timeout = '15s'`);
      const doc = YAML.parse(text);
      if (doc && typeof doc === 'object' && !Array.isArray(doc)) {
         const tmp = `rpxdiff-${randomBytes(6).toString('hex')}`;
         await importSpec(c, workspace, YAML.stringify({ ...doc, app: tmp }), 'bandingkan');
         const spec = { ...(await exportSpec(c, workspace, tmp)), app: alias };
         const body = specYamlBody(spec);
         out = { text: body, doc: YAML.parse(body) };
      }
   } catch {
      out = null;
   } finally {
      await c.query('rollback').catch(() => {});
      c.release();
   }
   if (CANON.size >= CANON_MAX) CANON.delete(CANON.keys().next().value!);
   CANON.set(key, out);
   return out;
}

const stamp = (d: string) => pgTime(d)!.toISOString().slice(0, 19).replace(/[-:T]/g, '');

interface Result {
   from: string; to: string; mode: Mode; all: boolean; hunks: Hunk[];
   added: number; removed: number; changes: Change[] | null; older: boolean;
   /** a version could not be put in export form, so written-out defaults may show as changes */
   rough?: boolean;
}

function diffView(dev: DevSession, a: { alias: string; name: string }, vs: Ver[], r: Result | null): SafeHtml {
   const base = appUrl(a.alias);
   const crumbs = [{ label: 'Aplikasi', href: '/builder/apps' }, { label: a.name, href: base }];
   if (!r) {
      return shell({ dev, section: 'apps', title: 'Bandingkan versi', crumbs, body: html`<section class="r-region"><div class="r-region__body">
        <div class="r-empty"><p class="r-empty__title">Belum ada versi lain untuk dibandingkan</p>
        <p class="r-help">Setiap simpan di builder dan setiap impor menambah satu versi di riwayat. Ubah aplikasi sekali, lalu kembali ke sini.</p>
        <p><a class="r-btn" href="${base}">Kembali ke aplikasi</a></p></div></div></section>` });
   }
   const opt = (sel: string) => vs.map((v, i) => html`<option value="${v.id}"${attrIf('selected', v.id === sel)}>${when(v.at)} · ${v.by}${i === 0 ? ' (aktif)' : ''}</option>`);
   const qs = (over: Record<string, string>) => new URLSearchParams({
      from: r.from, to: r.to, ...(r.mode === 'raw' ? { mode: 'raw' } : {}), ...(r.all ? { ctx: 'all' } : {}), ...over,
   }).toString();
   const form = html`<form class="r-region" method="get" action="${base}/versions/diff" aria-labelledby="vd-form-title">
  <div class="r-region__header"><h2 class="r-region__title" id="vd-form-title">Versi yang dibandingkan</h2></div>
  <div class="r-region__body"><div class="r-form">
    <div class="r-field r-col-6"><label class="r-label" for="vd-from">Versi lama</label>
      <select class="r-input" id="vd-from" name="from">${opt(r.from)}</select></div>
    <div class="r-field r-col-6"><label class="r-label" for="vd-to">Versi baru</label>
      <select class="r-input" id="vd-to" name="to">${opt(r.to)}</select></div>
    <div class="r-field r-col-6"><label class="r-label" for="vd-mode">Bandingkan</label>
      <select class="r-input" id="vd-mode" name="mode">
        <option value="tidy"${attrIf('selected', r.mode === 'tidy')}>Isi spec (dirapikan seperti Ekspor)</option>
        <option value="raw"${attrIf('selected', r.mode === 'raw')}>Teks persis seperti diimpor</option></select></div>
    <div class="r-field r-col-6"><label class="r-label" for="vd-ctx">Baris yang ditampilkan</label>
      <select class="r-input" id="vd-ctx" name="ctx">
        <option value="3"${attrIf('selected', !r.all)}>Perubahan dan 3 baris di sekitarnya</option>
        <option value="all"${attrIf('selected', r.all)}>Semua baris</option></select></div>
  </div></div>
  <div class="r-region__footer"><button type="submit" class="r-btn r-btn--primary">${icon('git-compare')} Bandingkan</button>
    <a class="r-btn r-btn--ghost" href="${base}/versions/diff?${qs({ from: r.to, to: r.from })}">Tukar</a></div>
</form>`;

   const same = r.from === r.to;
   const none = !r.hunks.length;
   const notes = html`${same ? alert('info', 'Versi yang sama dipilih dua kali', html`<p>Pilih versi lain di <strong>Versi lama</strong> atau <strong>Versi baru</strong>.</p>`) : ''}
${r.rough ? alert('info', 'Sebagian versi dirapikan seadanya', html`<p>Salah satu versi tidak bisa dibaca ulang oleh pandawapex versi ini (mis. tabelnya sudah tidak ada), jadi hanya dirapikan teksnya. Nilai bawaan yang ditulis lengkap di satu versi (mis. <code>col_span: 12</code>) bisa tampil sebagai perubahan.</p>`) : ''}
${!same && r.older ? alert('warning', 'Versi baru lebih tua dari versi lama', html`<p>Tanda + dan − terbalik dari urutan waktu. Klik <strong>Tukar</strong> untuk membaliknya.</p>`) : ''}`;

   const summary = html`<section class="r-region" aria-labelledby="vd-sum-title">
  <div class="r-region__header"><h2 class="r-region__title" id="vd-sum-title">Ringkasan perubahan</h2></div>
  <div class="r-region__body">
    <p class="r-help" role="status">${none ? 'Tidak ada perbedaan.' : html`<span class="r-diff__count r-diff__count--add">+${INT.format(r.added)}</span> baris ditambah, <span class="r-diff__count r-diff__count--del">−${INT.format(r.removed)}</span> baris dihapus.`}</p>
    ${r.changes === null ? html`<p class="r-help">Salah satu versi bukan YAML yang bisa dibaca, jadi ringkasan per komponen tidak tersedia.</p>`
      : r.changes.length ? changeList(r.changes)
         : none ? '' : html`<p class="r-help">Isinya sama; yang berbeda hanya penulisan (komentar, urutan kunci, tanda kutip). Pilih <strong>Isi spec</strong> untuk menyembunyikannya.</p>`}
  </div></section>`;

   const shownRows = Math.min(MAX_ROWS, r.hunks.reduce((n, h) => n + h.ops.length + 1, 0));
   const body = none ? html`<div class="r-empty"><p class="r-empty__title">Kedua versi sama</p></div>`
      : html`<div class="r-table-wrap" tabindex="0" role="group" aria-label="Perbedaan baris">${diffTable(r.hunks)}</div>
         ${shownRows >= MAX_ROWS ? html`<p class="r-help r-sql__status">Hanya ${INT.format(MAX_ROWS)} baris pertama yang ditampilkan. Unduh .diff untuk semuanya.</p>` : ''}`;
   const diff = html`<section class="r-region" aria-labelledby="vd-diff-title">
  <div class="r-region__header"><h2 class="r-region__title" id="vd-diff-title">Perbedaan</h2>
    ${none ? '' : html`<div class="r-region__actions"><a class="r-btn r-btn--sm" href="${base}/versions/diff?${qs({ format: 'diff' })}" download>${icon('download')} Unduh .diff</a></div>`}</div>
  <div class="r-region__body${none ? '' : ' r-region__body--flush'}">${body}</div></section>`;
   return shell({ dev, section: 'apps', title: 'Bandingkan versi', crumbs, body: html`${notes}${form}${summary}${diff}` });
}

const KIND: Record<Change['kind'], [string, string]> = {
   add: ['success', 'Ditambah'], remove: ['danger', 'Dihapus'], change: ['info', 'Diubah'],
};

function changeList(cs: Change[]): SafeHtml {
   const shown = cs.slice(0, MAX_CHANGES);
   return html`<ul class="r-diff__changes">${shown.map(c => html`<li>
     <span class="r-badge r-badge--${KIND[c.kind][0]}">${KIND[c.kind][1]}</span>
     <span>${c.path.map((p, i) => html`${i ? html`<span class="r-muted" aria-hidden="true"> › </span><span class="r-sr-only">, </span>` : ''}${p}`)}${c.props.length ? html` <span class="r-muted">(${c.props.slice(0, 8).map((p, i) => html`${i ? ', ' : ''}<span class="r-mono">${p}</span>`)}${c.props.length > 8 ? ` dan ${c.props.length - 8} lainnya` : ''})</span>` : ''}</span></li>`)}</ul>
   ${cs.length > MAX_CHANGES ? html`<p class="r-help">Dan ${INT.format(cs.length - MAX_CHANGES)} perubahan lain.</p>` : ''}`;
}

function diffTable(hs: Hunk[]): SafeHtml {
   let budget = MAX_ROWS;
   const rows: SafeHtml[] = [];
   for (const h of hs) {
      if (budget-- <= 0) break;
      const aEnd = h.aStart + h.aLen - 1, bEnd = h.bStart + h.bLen - 1;
      rows.push(html`<tr class="r-diff__hunk"><th scope="rowgroup" colspan="3">Baris ${h.aLen ? `${h.aStart}–${aEnd}` : '—'} → ${h.bLen ? `${h.bStart}–${bEnd}` : '—'}</th></tr>`);
      for (const o of h.ops) {
         if (budget-- <= 0) break;
         const cls = o.t === '+' ? ' r-diff__line--add' : o.t === '-' ? ' r-diff__line--del' : '';
         const sr = o.t === '+' ? 'ditambah: ' : o.t === '-' ? 'dihapus: ' : '';
         rows.push(html`<tr class="r-diff__line${cls}"><td class="r-diff__no">${o.a ?? ''}</td><td class="r-diff__no">${o.b ?? ''}</td><td class="r-diff__code"><span class="r-diff__mark" aria-hidden="true">${o.t === ' ' ? '' : o.t === '-' ? '−' : '+'}</span>${sr ? html`<span class="r-sr-only">${sr}</span>` : ''}${o.text}</td></tr>`);
      }
   }
   return html`<table class="r-diff">
  <caption class="r-sr-only">Perbedaan baris; kolom pertama nomor baris versi lama, kedua versi baru</caption>
  <thead class="r-sr-only"><tr><th scope="col">Baris lama</th><th scope="col">Baris baru</th><th scope="col">Isi</th></tr></thead>
  <tbody>${rows}</tbody></table>`;
}
