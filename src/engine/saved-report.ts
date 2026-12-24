import { html, raw, type SafeHtml } from './html.ts';
import type { RegionDef } from './model.ts';
import type { Evaluator } from './guard.ts';
import type { Ctx } from './usercode.ts';
import type { IrAgg, IrFilter, IrHighlight, IrState, IrSummary } from './ir.ts';
import { icon } from './templates.ts';
import { pageUrl } from './runtime.ts';
import { T } from './ui-text.ts';

// Saved reports of an interactive report (padanan APEX "Saved Reports"). A report is the settings a user can change on
// the report: search, filters, sort and the columns shown. Three kinds, kept in rpx.saved_reports (migration 0012):
// - primary: the report everyone starts from, saved by a developer of the workspace (else the spec's own settings);
// - public: saved by a user the region allows (saved_reports.public), visible to every user of the report;
// - private: saved by a signed-in user for themselves; one may be marked to open when they sign in (is_default).
// The settings saved are always the ones in the user's session (never posted), and are checked again when applied:
// a filter or column the developer removed since is left out, as for any other report state.

export type ReportKind = 'primary' | 'public' | 'private';
export interface ReportSettings {
   q: string; sort: { col: string; dir: 'asc' | 'desc' } | null; filters: IrFilter[]; cols: string[] | null; breaks: string[]; aggs: IrAgg[];
   highlights: IrHighlight[]; summary: IrSummary | null;
}
export interface SavedReport {
   id: string; kind: ReportKind; ownerId: string | null; ownerName: string; name: string; isDefault: boolean; settings: ReportSettings;
}
export interface ReportRights { userId: string | null; savePrivate: boolean; savePublic: boolean; dev: boolean }

const OPS = new Set(['contains', 'eq', 'ne', 'lt', 'le', 'gt', 'ge', 'null', 'notnull']);
const AGG_FNS = new Set(['sum', 'avg', 'min', 'max', 'count']);
const str = (x: unknown, max: number) => (typeof x === 'string' ? x : '').slice(0, max);

/** Settings as stored (or as found in a session), made safe: anything malformed is dropped, not trusted. */
export function toSettings(raw: unknown): ReportSettings {
   const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
   const so = o.sort as Record<string, unknown> | null | undefined;
   const sort = so && typeof so.col === 'string' ? { col: so.col.slice(0, 128), dir: so.dir === 'desc' ? 'desc' as const : 'asc' as const } : null;
   const filters = (Array.isArray(o.filters) ? o.filters : []).slice(0, 10).flatMap((f: any): IrFilter[] =>
      f && typeof f.col === 'string' && OPS.has(f.op) ? [{ col: f.col.slice(0, 128), op: f.op, val: f.val === null || f.val === undefined ? null : str(f.val, 200) }] : []);
   const cols = Array.isArray(o.cols) ? o.cols.filter((c): c is string => typeof c === 'string').slice(0, 200) : null;
   const breaks = (Array.isArray(o.breaks) ? o.breaks : []).filter((c): c is string => typeof c === 'string').slice(0, 2).map(c => c.slice(0, 128));
   const aggs = (Array.isArray(o.aggs) ? o.aggs : []).slice(0, 6).flatMap((a: any): IrAgg[] =>
      a && typeof a.col === 'string' && AGG_FNS.has(a.fn) ? [{ col: a.col.slice(0, 128), fn: a.fn }] : []);
   const highlights = (Array.isArray(o.highlights) ? o.highlights : []).slice(0, 6).flatMap((h: any): IrHighlight[] =>
      h && typeof h.col === 'string' && OPS.has(h.op) && ['kuning', 'hijau', 'merah', 'biru'].includes(h.color)
         ? [{ col: h.col.slice(0, 128), op: h.op, val: h.val === null || h.val === undefined ? null : str(h.val, 200), color: h.color, scope: h.scope === 'cell' ? 'cell' : 'row' }] : []);
   const s = o.summary as any;
   const summary: IrSummary | null = s && typeof s.by === 'string' && AGG_FNS.has(s.fn) && ['table', 'bar', 'pie'].includes(s.as)
      ? { by: s.by.slice(0, 128), fn: s.fn, of: typeof s.of === 'string' ? s.of.slice(0, 128) : null, as: s.as } : null;
   return { q: str(o.q, 200), sort, filters, cols: cols && cols.length ? cols : null, breaks, aggs, highlights, summary };
}
export const settingsOf = (st: IrState): ReportSettings => ({
   q: st.q, sort: st.sort, filters: st.filters, cols: st.cols, breaks: st.breaks, aggs: st.aggs, highlights: st.highlights, summary: st.summary,
});

/** The reports this user can open on this region: the primary one, every public one, their own private ones. */
export async function listReports(ctx: Ctx, r: RegionDef): Promise<SavedReport[]> {
   const res = await ctx.pool.query(
      `select id, kind, owner_id, owner_name, name, is_default, settings
         from rpx.saved_reports
        where app_id = $1 and page_no = $2 and region_sid = $3 and (kind <> 'private' or owner_id = $4)
        order by case kind when 'primary' then 0 when 'public' then 1 else 2 end, lower(name)`,
      [ctx.app.id, r.pageNo, r.staticId, ctx.session.appUserId]);
   return res.rows.map(x => ({
      id: x.id, kind: x.kind, ownerId: x.owner_id, ownerName: x.owner_name, name: x.name, isDefault: x.is_default, settings: toSettings(x.settings),
   }));
}

export async function reportRights(ev: Evaluator, ctx: Ctx, r: RegionDef): Promise<ReportRights> {
   const userId = ctx.session.appUserId;
   const may = async (rule: RegionDef['reportSaving']['private']) => !!userId && rule.allowed && await ev.authorized(rule.authzId);
   return { userId, dev: !!ctx.dev, savePrivate: await may(r.reportSaving.private), savePublic: await may(r.reportSaving.public) };
}

/** May this user change or delete the report? The primary one: developers. Public: its owner or a developer. Private: its owner. */
export function canEdit(rep: SavedReport, rights: ReportRights): boolean {
   if (rep.kind === 'primary') return rights.dev;
   if (rep.kind === 'public') return rights.dev || (!!rights.userId && rep.ownerId === rights.userId);
   return !!rights.userId && rep.ownerId === rights.userId;
}

const KIND_LABEL: Record<ReportKind, string> = { primary: 'utama', public: 'publik', private: 'pribadi' };
export const reportLabel = (rep: SavedReport) => rep.kind === 'primary' ? T('Laporan utama') : rep.name;

export interface ActionResult { ok: string | null; problem: string | null; state: IrState }

/**
 * One change to the saved reports, from the report's panel (POST …/region/:sid/report). The settings saved are those of
 * `st`, the user's current report state; returns the state to keep (pointing at the report saved, or back at the primary
 * report after the current one was deleted) and the message to show once.
 */
export async function reportAction(ctx: Ctx, r: RegionDef, rights: ReportRights, st: IrState, reports: SavedReport[],
                                   body: Record<string, string>, primaryState: () => IrState): Promise<ActionResult> {
   const action = body.action;
   const fail = (problem: string): ActionResult => ({ ok: null, problem, state: st });
   const name = (body.name ?? '').trim().replace(/\s+/g, ' ');
   const badName = !name || name.length > 80 ? T('Isi nama laporan, paling banyak 80 karakter.') : null;
   const settings = settingsOf(st);
   const c = await ctx.pool.connect();
   let open = false;
   try {
      await c.query('begin');
      open = true;
      const where = [ctx.app.id, r.pageNo, r.staticId];
      const clearDefault = () => c.query(
         'update rpx.saved_reports set is_default = false where app_id = $1 and page_no = $2 and region_sid = $3 and owner_id = $4 and is_default',
         [...where, rights.userId]);
      let out: ActionResult;
      if (action === 'save') {
         const kind = body.kind === 'public' || body.kind === 'primary' ? body.kind : 'private';
         const allowed = kind === 'primary' ? rights.dev : kind === 'public' ? rights.savePublic : rights.savePrivate;
         if (!allowed) return fail(T('Anda tidak berhak menyimpan laporan %0 di sini.', T(KIND_LABEL[kind])));
         if (kind === 'primary') {
            await c.query(
               `insert into rpx.saved_reports (app_id, page_no, region_sid, kind, owner_id, owner_name, name, settings)
                values ($1, $2, $3, 'primary', null, $4, 'Laporan utama', $5)
                on conflict (app_id, page_no, region_sid) where kind = 'primary'
                do update set settings = excluded.settings, owner_name = excluded.owner_name`,
               [...where, ctx.dev!.username, settings]);
            out = { ok: T('Laporan utama disimpan. Pengguna yang belum memilih laporan lain kini memulai dari sini.'), problem: null, state: { ...st, report: null } };
         } else {
            if (badName) return fail(badName);
            const isDefault = kind === 'private' && body.default === 'Y';
            if (isDefault) await clearDefault();
            const ins = await c.query(
               `insert into rpx.saved_reports (app_id, page_no, region_sid, kind, owner_id, owner_name, name, is_default, settings)
                values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
                on conflict do nothing
                returning id`,
               [...where, kind, rights.userId, ctx.session.username, name, isDefault, settings]);
            if (!ins.rowCount) {
               return fail(T('Sudah ada laporan %0 bernama “%1”. Pakai nama lain, atau buka laporan itu lalu pilih Simpan perubahan.', T(KIND_LABEL[kind]), name));
            }
            out = { ok: T('Laporan %0 “%1” disimpan.', T(KIND_LABEL[kind]), name), problem: null, state: { ...st, report: ins.rows[0].id } };
         }
      } else if (action === 'update' || action === 'rename' || action === 'delete') {
         const rep = reports.find(x => x.id === body.report);
         if (!rep || !canEdit(rep, rights)) return fail(T('Laporan itu tidak ada lagi atau bukan milik Anda.'));
         if (action === 'update') {
            const isDefault = rep.kind === 'private' && body.default === 'Y';
            if (isDefault && !rep.isDefault) await clearDefault();
            await c.query('update rpx.saved_reports set settings = $2, is_default = $3 where id = $1', [rep.id, settings, isDefault]);
            out = { ok: rep.kind === 'primary' ? T('Perubahan laporan utama disimpan.') : T('Perubahan laporan “%0” disimpan.', rep.name), problem: null,
                    state: { ...st, report: rep.kind === 'primary' ? null : rep.id } };
         } else if (action === 'rename') {
            if (rep.kind === 'primary') return fail(T('Laporan utama tidak bisa diganti namanya.'));
            if (badName) return fail(badName);
            const upd = await c.query(
               `update rpx.saved_reports s set name = $2 where id = $1
                  and not exists (select 1 from rpx.saved_reports o
                                   where o.id <> s.id and o.app_id = s.app_id and o.page_no = s.page_no and o.region_sid = s.region_sid
                                     and o.kind = s.kind and lower(o.name) = lower($2) and (s.kind = 'public' or o.owner_id = s.owner_id))`,
               [rep.id, name]);
            if (!upd.rowCount) return fail(T('Sudah ada laporan %0 bernama “%1”. Pakai nama lain.', T(KIND_LABEL[rep.kind]), name));
            out = { ok: T('Laporan “%0” sekarang bernama “%1”.', rep.name, name), problem: null, state: st };
         } else {
            await c.query('delete from rpx.saved_reports where id = $1', [rep.id]);
            const current = st.report === rep.id || (rep.kind === 'primary' && st.report === null);
            out = rep.kind === 'primary'
               ? { ok: T('Laporan utama dihapus. Laporan kembali ke pengaturan bawaan aplikasi.'), problem: null, state: current ? { ...primaryState(), report: null } : st }
               : { ok: T('Laporan “%0” dihapus.', rep.name), problem: null, state: current ? primaryState() : st };
         }
      } else {
         return fail(T('Perintah laporan tidak dikenal.'));
      }
      await c.query('commit');
      open = false;
      return out;
   } finally {
      if (open) await c.query('rollback').catch(() => {});
      c.release();
   }
}

// --- the Laporan panel -------------------------------------------------------------------------------------------
export function reportsUrl(ctx: Ctx, r: RegionDef): string {
   return `${pageUrl(ctx, r.pageNo)}/region/${encodeURIComponent(r.staticId)}/report`;
}

/**
 * The panel next to Filter and Kolom: open a report, change or delete the current one, save the current settings as a
 * new one. Returns the panel and the forms it posts with (rendered after the page form, forms cannot nest).
 */
export function reportPanel(ctx: Ctx, r: RegionDef, st: IrState, reports: SavedReport[], rights: ReportRights, base: string, P: (k: string) => string,
      grid = false): { panel: SafeHtml; forms: SafeHtml; current: SavedReport | null } {
   // a report reloads only its region (data-ir-form); a grid reloads the page, after asking about unsaved changes
   const mark = raw(grid ? 'data-grid-form' : `data-ir-form="${r.staticId}"`);
   const id = `ir-${r.staticId}`;
   const action = reportsUrl(ctx, r);
   const csrf = html`<input type="hidden" name="__csrf" value="${ctx.session.csrf}">`;
   const primary = reports.find(x => x.kind === 'primary') ?? null;
   const current = st.report ? reports.find(x => x.id === st.report) ?? null : null;
   const publics = reports.filter(x => x.kind === 'public');
   const privates = reports.filter(x => x.kind === 'private');
   // the report the "this report" part is about: the one open, or the primary one when a developer has it open
   const editable = current ? (canEdit(current, rights) ? current : null) : primary && rights.dev ? primary : null;
   const canSave = rights.savePrivate || rights.savePublic || rights.dev;
   const kinds: [ReportKind, string][] = [];
   if (rights.savePrivate) kinds.push(['private', 'Pribadi (hanya saya)']);
   if (rights.savePublic) kinds.push(['public', T('Publik (semua pengguna laporan ini)')]);
   if (rights.dev) kinds.push(['primary', T('Laporan utama (developer: titik awal semua pengguna)')]);

   // the forms stay outside the region (forms cannot nest) and are not replaced when the report reloads in place;
   // which report a button acts on is a hidden input inside the region, so it always matches what is shown
   const post = (suffix: string, act: string) => html`<form id="${id}-${suffix}" method="post" action="${action}"${grid ? raw(' data-grid-form') : ''}>${csrf}<input type="hidden" name="action" value="${act}"></form>`;
   const forms = html`<form id="${id}-r" method="get" action="${base}#${r.staticId}" ${mark} data-ir-focus="report"></form>
      ${post('u', 'update')}${post('d', 'delete')}${post('n', 'rename')}${canSave ? post('s', 'save') : ''}`;

   const opt = (rep: SavedReport) => html`<option value="${rep.id}"${st.report === rep.id ? html` selected` : ''}>${rep.name}${rep.isDefault ? ` ${T('(dibuka saat masuk)')}` : ''}${rep.kind === 'public' && rep.ownerId !== rights.userId ? ` · ${rep.ownerName}` : ''}</option>`;
   const open = publics.length || privates.length ? html`<div class="r-field"><label class="r-label" for="${id}-rs">${T('Buka laporan')}</label>
         <select class="r-input" id="${id}-rs" name="${P('rpt')}" form="${id}-r">
           <option value=""${st.report ? '' : html` selected`}>${T('Laporan utama')}</option>
           ${publics.length ? html`<optgroup label="Publik">${publics.map(opt)}</optgroup>` : ''}
           ${privates.length ? html`<optgroup label="Pribadi">${privates.map(opt)}</optgroup>` : ''}
         </select></div>
         <button type="submit" class="r-btn" form="${id}-r">Buka</button>`
      : html`<p class="r-ir-panel__note">${T('Belum ada laporan tersimpan selain laporan utama.')}</p>`;

   const editPart = editable ? html`<div class="r-ir-panel__part">
         ${['u', 'd', 'n'].map(f => html`<input type="hidden" name="report" value="${editable.id}" form="${id}-${f}">`)}
         <h3 class="r-ir-panel__title">${editable.kind === 'primary' ? T('Laporan utama') : T('Laporan “%0”', editable.name)}</h3>
         ${editable.kind === 'private' ? html`<label class="r-choice"><input type="checkbox" name="default" value="Y" form="${id}-u"${editable.isDefault ? html` checked` : ''}> <span>${T('Buka saat saya masuk')}</span></label>` : ''}
         <div class="r-ir-panel__row">
           <button type="submit" class="r-btn r-btn--primary" form="${id}-u">${icon('save')} ${T('Simpan perubahan')}</button>
           <button type="submit" class="r-btn r-btn--danger" form="${id}-d" data-confirm="${editable.kind === 'primary' ? T('Hapus laporan utama? Semua pengguna kembali ke pengaturan bawaan aplikasi.') : T('Hapus laporan “%0”?', editable.name)}">${icon('trash-2')} ${editable.kind === 'primary' ? T('Kembalikan bawaan') : T('Hapus')}</button>
         </div>
         ${editable.kind !== 'primary' ? html`<div class="r-field"><label class="r-label" for="${id}-nn">${T('Nama baru')}</label>
           <input class="r-input" id="${id}-nn" name="name" form="${id}-n" maxlength="80" value="${editable.name}" required></div>
           <button type="submit" class="r-btn" form="${id}-n">${T('Ganti nama')}</button>` : ''}
      </div>` : '';

   const savePart = canSave ? html`<div class="r-ir-panel__part">
         <h3 class="r-ir-panel__title">${T('Simpan sebagai laporan baru')}</h3>
         <div class="r-field"><label class="r-label" for="${id}-sn">${T('Nama laporan')}</label>
           <input class="r-input" id="${id}-sn" name="name" form="${id}-s" maxlength="80" placeholder="mis. Gaji di atas 10 juta"></div>
         ${kinds.length > 1 ? html`<fieldset class="r-fieldset"><legend class="r-label">${T('Untuk')}</legend><div class="r-choice-group">
             ${kinds.map(([k, label], i) => html`<label class="r-choice"><input type="radio" name="kind" value="${k}" form="${id}-s"${i === 0 ? html` checked` : ''}> <span>${label}</span></label>`)}
           </div></fieldset>`
         : html`<input type="hidden" name="kind" value="${kinds[0][0]}" form="${id}-s">`}
         ${rights.savePrivate ? html`<label class="r-choice"><input type="checkbox" name="default" value="Y" form="${id}-s"> <span>${T('Buka saat saya masuk (laporan pribadi)')}</span></label>` : ''}
         <button type="submit" class="r-btn r-btn--primary" form="${id}-s">${icon('save')} ${T('Simpan')}</button>
      </div>` : '';

   const panel = html`<details class="r-ir-filter r-ir-report">
        <summary class="r-btn" data-ir-key="report">${icon('save')} ${T('Laporan')}</summary>
        <div class="r-ir-filter__panel r-ir-panel">
          <div class="r-ir-panel__part">${open}</div>
          ${editPart}
          ${savePart}
        </div>
      </details>`;
   return { panel, forms, current };
}

/** The Kolom panel: which of the report's columns are shown (and downloaded). */
export function columnPanel(r: RegionDef, cols: { name: string; label: string }[], shown: Set<string>, base: string, P: (k: string) => string,
      grid = false, fixed: Set<string> = new Set()): { panel: SafeHtml; forms: SafeHtml } {
   const id = `ir-${r.staticId}-k`;
   // a grid's key and required columns are always shown (a new row needs them): ticked, not changeable, still sent
   return {
      forms: html`<form id="${id}" method="get" action="${base}#${r.staticId}" ${raw(grid ? 'data-grid-form' : `data-ir-form="${r.staticId}"`)} data-ir-focus="columns"></form>`,
      panel: html`<details class="r-ir-filter">
        <summary class="r-btn" data-ir-key="columns">${icon('table')} ${T('Kolom')}</summary>
        <div class="r-ir-filter__panel r-ir-panel">
          <input type="hidden" name="${P('cols')}" value="1" form="${id}">
          <fieldset class="r-fieldset"><legend class="r-label">${T('Kolom yang ditampilkan')}</legend><div class="r-choice-group">
            ${cols.map(c => fixed.has(c.name)
               ? html`<label class="r-choice"><input type="checkbox" checked disabled> <span>${c.label} ${T('(selalu tampil)')}</span></label><input type="hidden" name="${P('col')}" value="${c.name}" form="${id}">`
               : html`<label class="r-choice"><input type="checkbox" name="${P('col')}" value="${c.name}" form="${id}"${shown.has(c.name) ? html` checked` : ''}> <span>${c.label}</span></label>`)}
          </div></fieldset>
          <button type="submit" class="r-btn r-btn--primary" form="${id}">${T('Terapkan')}</button>
        </div>
      </details>`,
   };
}

/** Where a user starts on a report they have not touched in this session: their default private report, else the primary one. */
export function startState(reports: SavedReport[], initial: IrState): IrState {
   const mine = reports.find(x => x.kind === 'private' && x.isDefault);
   if (mine) return { ...initial, ...mine.settings, page: 1, report: mine.id };
   const primary = reports.find(x => x.kind === 'primary');
   return primary ? { ...initial, ...primary.settings, page: 1, report: null } : initial;
}
