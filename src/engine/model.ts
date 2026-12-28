import { createHash } from 'node:crypto';
import { facetedSql, type FacetDef } from './facet-sql.ts';
import { i18nOf, type I18n } from './i18n.ts';
import { themeOf, type ThemeDef } from './theme.ts';
import type pg from 'pg';

// In-memory application definition, loaded from rpx.* and cached per spec_hash.

export interface Target { page: number; items?: Record<string, string>; clear_cache?: string | null }
export interface Condition {
   item_not_null?: string; item_null?: string; item_equals?: { item: string; value: string };
   request_equals?: string; request_in?: string[]; sql_expression?: string; sql_exists?: string; never?: true;
}
export interface AuthzDef { id: string; name: string; type: string; source: string; evaluation: string; errorMsg: string }
export interface ComputationDef { itemName: string; point: string; type: string; expression: string; condition: Condition | null }
/** what every renderable/runnable component may carry */
export interface Guarded { authzId: string | null; condition: Condition | null }

export interface ItemDef {
   id: string; name: string; type: string; label: string | null; regionId: string | null;
   colSpan: number; required: boolean; protection: string;
   column: string | null; pk: boolean; defaultValue: string | null;
   /** inline or shared list of values; `key` identifies it (for caches) */
   lov: LovDef | null;
   /** text of the empty choice: null = no empty choice */
   nullDisplay: string | null;
   /** parent items: when one changes, the list is reloaded and the value cleared */
   cascade: string[];
   /** checkbox / switch */
   onValue: string; offValue: string;
   /** radio / checkbox group laid out side by side */
   inline: boolean;
   /** display_only formatting */
   format: string | null;
   /** when this holds: shown as text, posted value ignored */
   readOnly: Condition | null;
   help: string | null; placeholder: string | null; maxLength: number | null;
   authzId: string | null; condition: Condition | null;
   /** file item: where the name and type go, size limit (KB) and accepted types */
   file: FileDef | null;
   /** static id of the content row that shows this hidden item as row boxes (display.selection) */
   selectionOf?: string;
}
export interface FileDef { nameColumn: string | null; mimeColumn: string | null; maxKb: number; accept: string | null }
export interface LovDef { key: string; static?: { display: string; return: string }[]; sql?: string }
export interface ButtonDef {
   name: string; label: string; action: string; target: Target | null; hot: boolean; position: string;
   confirm: string | null; style: string; regionId: string | null; condition: Condition | null; authzId: string | null;
}
export interface ColumnDef {
   name: string; label: string; dataType: string; isPk: boolean; hidden: boolean; link: Target | null; searchable: boolean; sortable: boolean; format: string | null;
   /** interactive grid: how the cell is edited (type null = from the column's database type); null = not edited */
   edit?: GridEditDef | null;
}
export interface GridEditDef { type: string | null; lov: LovDef | null; nullDisplay: string | null; required: boolean; maxLength: number | null }
export interface RegionDef {
   id: string; staticId: string; type: string; title: string | null; sourceType: string | null; source: string | null;
   /** the page it is on: per-page session state (search, sort, selected master row) is keyed with it */
   pageNo: number;
   template: string; colSpan: number; newRow: boolean; pageSize: number; emptyText: string | null; maxDownloadRows: number;
   columns: ColumnDef[]; items: ItemDef[]; buttons: ButtonDef[]; condition: Condition | null; authzId: string | null;
   /** interactive report sort until the user picks one */
   defaultSort: { col: string; dir: 'asc' | 'desc' } | null;
   chart: { type: 'bar' | 'pie' | 'line' | 'area' | 'stacked_bar'; format?: string; value_label?: string; series?: { column: string; label: string }[] } | null;
   /** list / content_row / cards from SQL: text templates with #COLUMN# */
   display: DisplayDef | null;
   /** list region with fixed entries */
   entries: ListEntryDef[];
   /** region_selector: the regions it shows as tabs (one at a time) or jumps to (scroll) */
   selector: { regions: string[]; mode: 'tabs' | 'scroll'; remember: boolean } | null;
   /** interactive_grid: which row operations are offered, each possibly behind an authorization scheme */
   gridOps: Record<GridOp, GridOpRule>;
   /** interactive_grid detail: master grid static id and this grid's column holding the master row's key */
   master: { region: string; column: string } | null;
   /** interactive_report: who may save private and public reports (same rules as grid operations) */
   reportSaving: { private: GridOpRule; public: GridOpRule };
   /** faceted_search: the region it filters, its facets, and that region's own query (the facets' counts read it) */
   filteredRegion: string | null; facets: FacetDef[]; facetBase: string | null;
}
export type GridOp = 'insert' | 'update' | 'delete';
/** allowed = offered at all; authzId = and only for users this scheme allows */
export interface GridOpRule { allowed: boolean; authzId: string | null }
export interface DisplayDef {
   title: string; subtitle?: string; body?: string; badge?: string; meta?: string; icon?: string; initials?: string;
   link?: Target; per_row?: number;
   image?: { column: string; key: string; mime_column?: string; alt?: string; position?: 'top' | 'start'; fit?: 'cover' | 'contain' };
   actions?: { label: string; link: Target; icon?: string; style?: string; authorization?: string; authzId: string | null; condition: null }[];
   search?: string[];
   selection?: { item: string; key: string; multiple?: boolean };
}
export interface ListEntryDef {
   label: string; description: string | null; icon: string | null; badge: string | null; target: Target | null;
   authzId: string | null; condition: Condition | null;
}
export interface ValidationDef {
   name: string; type: string; expression: string | null; errorMsg: string; item: string | null; whenButton: string | null; condition: Condition | null;
   /** grid validation: static_id of the interactive grid (runs once per new or changed row) and the column it is about */
   region: string | null; column: string | null;
}
export interface ProcessDef {
   name: string; point: string; type: string; regionId: string | null; code: string | null;
   whenButton: string | null; successMsg: string | null; errorMsg: string | null; condition: Condition | null;
}
/** A dynamic action as the browser gets it (spec names; see DynamicActionSpec). */
export interface DaActionDef {
   action: string; items?: string[]; regions?: string[]; buttons?: string[];
   value?: string; from_item?: string; message?: string; request?: string; on_load?: boolean;
   /** execute_server_code only; never sent to the browser */
   code?: string; items_to_submit?: string[]; items_to_return?: string[];
   custom_event?: string; function?: string;
}
export interface DaDef {
   name: string; event: string; items?: string[]; button?: string; regions?: string[]; custom_event?: string;
   when: Record<string, unknown> | null;
   actions: DaActionDef[]; else: DaActionDef[];
}
export interface BranchDef { target: Target; whenButton: string | null; condition: Condition | null }
export interface PageDef {
   id: string; no: number; alias: string | null; name: string; title: string | null; requiresAuth: boolean;
   breadcrumbParent: number | null; regions: RegionDef[]; items: ItemDef[]; buttons: ButtonDef[];
   validations: ValidationDef[]; processes: ProcessDef[]; branches: BranchDef[];
   authzId: string | null; computations: ComputationDef[]; mode: 'normal' | 'modal'; dialogSize: 'sm' | 'md' | 'lg';
   dynamicActions: DaDef[];
}
export interface NavDef {
   label: string; icon: string | null; target: { page?: number; url?: string }; children: NavDef[];
   authzId: string | null; condition: Condition | null;
}
export interface OidcConfig {
   issuer: string; clientId: string; clientSecretEnv: string; scopes: string; usernameClaim: string;
   groupsClaim: string | null; allowedDomains: string[]; provision: boolean; buttonLabel: string; allowBuiltin: boolean;
}
export interface AppDef {
   id: string; workspaceId: string; workspace: string; dbRole: string; alias: string; name: string; version: string;
   parsingSchema: string; homePage: number; specHash: string; timezone: string; authScheme: string;
   oidc: OidcConfig | null;
   authz: Map<string, AuthzDef>; authzId: string | null; computations: ComputationDef[];
   /** error_handling: messages per constraint, a function that writes the message, whether raw database messages are hidden */
   errorHandling: { constraints: Record<string, string>; fn: string | null; hideDatabaseMessages: boolean };
   sessionTimeoutSec: number; idleTimeoutSec: number;
   substitutions: Record<string, string>; pages: Map<number, PageDef>; pageAliases: Map<string, number>;
   itemsByName: Map<string, { item: ItemDef; page: number | null }>; nav: NavDef[];
   /** languages and translations; lang = the language this copy is in (see i18n.ts localize) */
   i18n: I18n; lang: string;
   /** look of the application (theme.ts) */
   theme: ThemeDef;
   /** the application's JavaScript file (spec javascript), served as …/app.js; null when it has none */
   javascript: string | null;
   /** a hash of it, for the versioned address */
   javascriptVersion: string | null;
}

const cache = new Map<string, AppDef>();

export async function loadApp(pool: pg.Pool, workspace: string, alias: string): Promise<AppDef | null> {
   const head = await pool.query(
      `select a.id, a.spec_hash from rpx.applications a join rpx.workspaces w on w.id = a.workspace_id
       where w.name = $1 and a.alias = $2`, [workspace, alias]);
   if (!head.rowCount) return null;
   const key = `${workspace}/${alias}`;
   const cached = cache.get(key);
   if (cached && cached.specHash === head.rows[0].spec_hash && cached.id === head.rows[0].id) return cached;
   const app = await readApp(pool, head.rows[0].id);
   cache.set(key, app);
   return app;
}

async function readApp(pool: pg.Pool, appId: string): Promise<AppDef> {
   const a = (await pool.query(
      `select a.*, w.name as ws_name, w.db_role
            , extract(epoch from a.session_timeout)::int as st, extract(epoch from a.idle_timeout)::int as it
            , (select scheme_type from rpx.auth_schemes s where s.app_id = a.id and s.is_current) as auth
            , (select attributes from rpx.auth_schemes s where s.app_id = a.id and s.is_current) as auth_attrs
       from rpx.applications a join rpx.workspaces w on w.id = a.workspace_id where a.id = $1`, [appId])).rows[0];
   const pagesQ = (await pool.query('select * from rpx.pages where app_id = $1 order by page_no', [appId])).rows;
   const regionsQ = (await pool.query(
      `select r.* from rpx.regions r join rpx.pages p on p.id = r.page_id where p.app_id = $1 order by r.seq`, [appId])).rows;
   const colsQ = (await pool.query(
      `select c.* from rpx.region_columns c join rpx.regions r on r.id = c.region_id join rpx.pages p on p.id = r.page_id
       where p.app_id = $1 order by c.seq`, [appId])).rows;
   const itemsQ = (await pool.query('select * from rpx.items where app_id = $1 order by seq', [appId])).rows;
   const lovQ = (await pool.query('select * from rpx.lovs where app_id = $1', [appId])).rows;
   const lovEntQ = (await pool.query(
      `select e.* from rpx.lov_entries e join rpx.lovs l on l.id = e.lov_id where l.app_id = $1 order by e.seq`, [appId])).rows;
   const shared = new Map<string, { lov: LovDef; nullDisplay: string | null }>(lovQ.map(l => [l.id, {
      lov: l.lov_type === 'sql' ? { key: `lov:${l.name}`, sql: l.source }
         : { key: `lov:${l.name}`, static: lovEntQ.filter(e => e.lov_id === l.id).map(e => ({ display: e.display_value, return: e.return_value })) },
      nullDisplay: l.attributes?.null_display ?? null,
   }]));
   const btnQ = (await pool.query(
      `select b.* from rpx.buttons b join rpx.pages p on p.id = b.page_id where p.app_id = $1 order by b.seq`, [appId])).rows;
   const valQ = (await pool.query(
      `select v.* from rpx.validations v join rpx.pages p on p.id = v.page_id where p.app_id = $1 order by v.seq`, [appId])).rows;
   const procQ = (await pool.query('select * from rpx.processes where app_id = $1 order by seq', [appId])).rows;
   const brQ = (await pool.query(
      `select b.* from rpx.branches b join rpx.pages p on p.id = b.page_id where p.app_id = $1 order by b.seq`, [appId])).rows;
   const authzQ = (await pool.query('select * from rpx.authz_schemes where app_id = $1', [appId])).rows;
   const compQ = (await pool.query('select * from rpx.computations where app_id = $1 order by seq', [appId])).rows;
   const daQ = (await pool.query(
      `select d.* from rpx.dynamic_actions d join rpx.pages p on p.id = d.page_id where p.app_id = $1 order by d.seq`, [appId])).rows;
   const daActQ = (await pool.query(
      `select x.* from rpx.da_actions x join rpx.dynamic_actions d on d.id = x.da_id join rpx.pages p on p.id = d.page_id
       where p.app_id = $1 order by x.seq`, [appId])).rows;
   const daAction = (x: any): DaActionDef => JSON.parse(JSON.stringify({
      action: x.action_type, ...x.affected, ...x.attributes,
      items_to_submit: x.items_to_submit?.length ? x.items_to_submit : undefined,
      items_to_return: x.items_to_return?.length ? x.items_to_return : undefined,
   }));
   const navQ = (await pool.query(
      `select e.* from rpx.nav_entries e join rpx.nav_lists l on l.id = e.list_id
       where l.app_id = $1 and l.name = 'navigation_menu' order by e.seq`, [appId])).rows;

   const item = (r: any): ItemDef => {
      const sh = r.lov_id ? shared.get(r.lov_id)! : null;
      const lov: LovDef | null = sh ? sh.lov
         : r.inline_lov ? { key: `item:${r.name}`, static: r.inline_lov.static, sql: r.inline_lov.sql } : null;
      // empty choice: item setting, else the lov's, else "" for optional items (required items get none)
      const nd = r.attributes?.null_display ?? r.inline_lov?.null_display ?? sh?.nullDisplay ?? null;
      return {
         id: r.id, name: r.name, type: r.item_type, label: r.label, regionId: r.region_id,
         colSpan: r.grid?.col_span ?? 12, required: r.is_required, protection: r.protection,
         column: r.source?.column ?? null, pk: !!r.source?.pk, defaultValue: r.default_value?.value ?? null,
         lov, nullDisplay: nd ?? (r.is_required ? null : ''), cascade: r.cascade_parents ?? [],
         onValue: r.attributes?.on_value ?? 'Y', offValue: r.attributes?.off_value ?? 'N', inline: !!r.attributes?.inline,
         format: r.format_mask ?? null, readOnly: r.attributes?.read_only ?? null,
         help: r.attributes?.help ?? null, placeholder: r.attributes?.placeholder ?? null,
         maxLength: r.attributes?.max_length ?? null, authzId: r.authz_scheme_id, condition: r.condition,
         file: r.item_type !== 'file' ? null : {
            nameColumn: r.attributes?.file?.filename_column ?? null, mimeColumn: r.attributes?.file?.mime_column ?? null,
            maxKb: r.attributes?.file?.max_size_kb ?? 2048, accept: r.attributes?.file?.accept ?? null },
      };
   };
   const sharedByName = new Map(lovQ.map(l => [l.name, shared.get(l.id)!]));
   const gridEdit = (region: string, col: string, e: any): GridEditDef => {
      const sh = e.lov?.name ? sharedByName.get(e.lov.name) ?? null : null;
      const lov: LovDef | null = sh ? sh.lov
         : e.lov ? { key: `grid:${region}.${col}`, static: e.lov.static, sql: e.lov.sql } : null;
      const nd = e.lov?.null_display ?? sh?.nullDisplay ?? null;
      return { type: e.type ?? null, lov, nullDisplay: nd ?? (e.required ? null : ''), required: !!e.required, maxLength: e.max_length ?? null };
   };
   // a scheme name that is not defined (import refuses it) must never grant access: it becomes an id no scheme has
   const authzByName = (name: string) => authzQ.find(a => a.name === name)?.id ?? `missing:${name}`;
   const rule = (x: unknown): GridOpRule => x === false ? { allowed: false, authzId: null }
      : x && typeof x === 'object' ? { allowed: true, authzId: authzByName(String((x as { authorization: string }).authorization)) }
      : { allowed: true, authzId: null };
   const gridOps = (o: any): Record<GridOp, GridOpRule> => ({ insert: rule(o?.insert), update: rule(o?.update), delete: rule(o?.delete) });
   // interactive report: private reports are offered to signed-in users unless switched off, public ones only when allowed
   const reportSaving = (o: any): RegionDef['reportSaving'] => ({ private: rule(o?.private ?? true), public: rule(o?.public ?? false) });
   const button = (r: any): ButtonDef => ({
      name: r.name, label: r.label, action: r.action, target: r.target, hot: r.is_hot, position: r.position,
      confirm: r.confirm_msg, style: r.attributes?.style ?? 'normal', regionId: r.region_id, condition: r.condition,
      authzId: r.authz_scheme_id,
   });
   const computation = (r: any): ComputationDef => ({
      itemName: r.item_name, point: r.point, type: r.comp_type, expression: r.expression, condition: r.condition,
   });

   const pages = new Map<number, PageDef>();
   const pageAliases = new Map<string, number>();
   const itemsByName = new Map<string, { item: ItemDef; page: number | null }>();
   for (const p of pagesQ) {
      const items = itemsQ.filter(i => i.page_id === p.id).map(item);
      const buttons = btnQ.filter(b => b.page_id === p.id).map(button);
      const regions: RegionDef[] = regionsQ.filter(r => r.page_id === p.id).map(r => ({
         id: r.id, staticId: r.static_id, pageNo: p.page_no, type: r.region_type, title: r.attributes?.title ?? null,
         sourceType: r.source_type, source: r.source, template: r.template,
         colSpan: r.grid?.col_span ?? 12, newRow: r.grid?.new_row ?? true,
         pageSize: r.attributes?.page_size ?? 15, emptyText: r.attributes?.empty_text ?? null,
         maxDownloadRows: r.attributes?.max_download_rows ?? 10000,
         defaultSort: r.attributes?.sort ? { col: r.attributes.sort.column, dir: r.attributes.sort.dir } : null,
         chart: r.attributes?.chart ?? null,
         display: r.attributes?.display ? {
            ...r.attributes.display,
            actions: r.attributes.display.actions?.map((a: any) => ({ ...a, authzId: a.authorization ? authzQ.find(x => x.name === a.authorization)?.id ?? null : null, condition: null })),
         } : null,
         entries: (r.attributes?.entries ?? []).map((e: any): ListEntryDef => ({
            label: e.label, description: e.description ?? null, icon: e.icon ?? null, badge: e.badge ?? null, target: e.target ?? null,
            authzId: e.authorization ? authzQ.find(a => a.name === e.authorization)?.id ?? null : null, condition: e.condition ?? null,
         })),
         selector: r.attributes?.selector ?? null,
         gridOps: gridOps(r.attributes?.operations),
         reportSaving: reportSaving(r.attributes?.saved_reports),
         master: r.attributes?.master ?? null,
         filteredRegion: r.attributes?.faceted?.filtered_region ?? null,
         facets: (r.attributes?.faceted?.facets ?? []).map((f: any): FacetDef => ({
            name: f.name, label: f.label ?? f.name, type: f.type, column: f.column ?? null, columns: f.columns ?? [],
            dataType: f.data_type === 'date' ? 'date' : 'number', ranges: f.ranges ?? [], manual: f.manual ?? true,
            lov: typeof f.lov === 'string' ? sharedByName.get(f.lov)?.lov ?? null
               : f.lov ? { key: `facet:${r.static_id}.${f.name}`, static: f.lov.static, sql: f.lov.sql } : null,
            order: f.order === 'count' ? 'count' : 'label', maxValues: f.max_values ?? 10, format: f.format ?? null, help: f.help ?? null,
         })),
         facetBase: null,
         columns: colsQ.filter(c => c.region_id === r.id).map(c => ({
            name: c.name, label: c.label, dataType: c.data_type, isPk: c.is_pk, hidden: c.hidden, link: c.link,
            searchable: c.searchable, sortable: c.sortable, format: c.format_mask,
            edit: c.edit ? gridEdit(r.static_id, c.name, c.edit) : null,
         })),
         items: items.filter(i => i.regionId === r.id),
         buttons: buttons.filter(b => b.regionId === r.id),
         condition: r.condition, authzId: r.authz_scheme_id,
      }));
      // a faceted search filters its region by wrapping that region's query once: the facet values are binds
      for (const fs of regions.filter(x => x.type === 'faceted_search' && x.filteredRegion)) {
         const t = regions.find(x => x.staticId === fs.filteredRegion);
         if (!t?.source) continue;
         fs.facetBase = t.source;
         t.source = facetedSql(t.source, fs.facets);
      }
      const page: PageDef = {
         id: p.id, no: p.page_no, alias: p.alias, name: p.name, title: p.title, requiresAuth: p.requires_auth,
         breadcrumbParent: p.attributes?.breadcrumb_parent ?? null, regions, items, buttons,
         validations: valQ.filter(v => v.page_id === p.id).map(v => ({
            name: v.name, type: v.val_type, expression: v.expression, errorMsg: v.error_msg,
            item: v.region_id ? null : v.associated_item, whenButton: v.when_button, condition: v.condition,
            region: v.region_id ? regionsQ.find(r => r.id === v.region_id)?.static_id ?? null : null,
            column: v.region_id ? v.associated_item : null,
         })),
         processes: procQ.filter(x => x.page_id === p.id).map(x => ({
            name: x.name, point: x.point, type: x.proc_type, regionId: x.region_id, code: x.code,
            whenButton: x.when_button, successMsg: x.success_msg, errorMsg: x.error_msg, condition: x.condition,
         })),
         branches: brQ.filter(b => b.page_id === p.id).map(b => ({ target: b.target, whenButton: b.when_button, condition: b.condition })),
         authzId: p.authz_scheme_id, mode: p.page_mode === 'modal' ? 'modal' : 'normal', dialogSize: p.attributes?.dialog_size ?? 'md',
         computations: compQ.filter(x => x.page_id === p.id).map(computation),
         dynamicActions: daQ.filter(d => d.page_id === p.id).map(d => ({
            name: d.name, event: d.event, items: d.selection?.items, button: d.selection?.button, regions: d.selection?.regions,
            custom_event: d.selection?.custom_event, when: d.client_condition,
            actions: daActQ.filter(x => x.da_id === d.id && x.fire_when).map(daAction),
            else: daActQ.filter(x => x.da_id === d.id && !x.fire_when).map(daAction),
         })),
      };
      for (const r of regions) {
         const sel = r.display?.selection;
         const it = sel && r.type === 'content_row' ? items.find(i => i.name === sel.item && i.type === 'hidden') : undefined;
         if (it) it.selectionOf = r.staticId;
      }
      pages.set(page.no, page);
      if (page.alias) pageAliases.set(page.alias, page.no);
      for (const i of items) itemsByName.set(i.name, { item: i, page: page.no });
   }
   for (const i of itemsQ.filter(i => !i.page_id)) itemsByName.set(i.name, { item: item(i), page: null });

   const buildNav = (parent: string | null): NavDef[] => navQ.filter(e => e.parent_id === parent).map(e => ({
      label: e.label, icon: e.icon, target: e.target, children: buildNav(e.id),
      authzId: e.authz_scheme_id, condition: e.condition,
   }));

   return {
      id: a.id, workspaceId: a.workspace_id, workspace: a.ws_name, dbRole: a.db_role, alias: a.alias, name: a.name,
      version: a.version, parsingSchema: a.parsing_schema, homePage: a.home_page_no, specHash: a.spec_hash,
      timezone: a.globalization?.timezone ?? 'Asia/Jakarta', authScheme: a.auth ?? 'builtin_accounts',
      oidc: a.auth === 'oidc' ? {
         issuer: a.auth_attrs.issuer, clientId: a.auth_attrs.client_id, clientSecretEnv: a.auth_attrs.client_secret_env,
         scopes: a.auth_attrs.scopes ?? 'openid profile email', usernameClaim: a.auth_attrs.username_claim ?? 'preferred_username',
         groupsClaim: a.auth_attrs.groups_claim ?? null, allowedDomains: a.auth_attrs.allowed_domains ?? [],
         provision: a.auth_attrs.provision ?? true, buttonLabel: a.auth_attrs.button_label ?? '',
         allowBuiltin: a.auth_attrs.allow_builtin ?? false,
      } : null,
      sessionTimeoutSec: a.st, idleTimeoutSec: a.it,
      substitutions: a.substitutions ?? {}, pages, pageAliases, itemsByName, nav: buildNav(null),
      authz: new Map(authzQ.map(x => [x.id, {
         id: x.id, name: x.name, type: x.scheme_type, source: x.source, evaluation: x.evaluation, errorMsg: x.error_msg,
      }])),
      authzId: a.authz_scheme_id,
      errorHandling: {
         constraints: a.error_handling?.constraints ?? {}, fn: a.error_handling?.function ?? null,
         hideDatabaseMessages: a.error_handling?.hide_database_messages === true,
      },
      computations: compQ.filter(x => !x.page_id).map(computation),
      i18n: i18nOf(a.i18n), lang: i18nOf(a.i18n).primary, theme: themeOf(a.theme),
      javascript: a.javascript ?? null,
      javascriptVersion: a.javascript ? createHash('sha256').update(a.javascript).digest('hex').slice(0, 10) : null,
   };
}
