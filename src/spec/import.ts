import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { Ajv } from 'ajv';
import YAML from 'yaml';
import type pg from 'pg';
import schema from './spec.schema.json' with { type: 'json' };
import { checkTheme, type ThemeSpec } from '../engine/theme.ts';

export const ENGINE_VERSION = '0.1.0';

// ---------- spec types (mirror spec.schema.json) ----------
export interface Target { page: number; items?: Record<string, string>; clear_cache?: string }
export interface LovSpec { static?: { display: string; return: string }[]; sql?: string; null_display?: string }
export interface ItemSpec {
   name: string; type: string; label?: string; help?: string; placeholder?: string; required?: boolean;
   col_span?: number; source?: { column: string; pk?: boolean }; default?: string; lov?: LovSpec | string;
   protection?: string; max_length?: number; authorization?: string; condition?: Condition;
   cascade?: string[]; null_display?: string; on_value?: string; off_value?: string; inline?: boolean;
   file?: { filename_column?: string; mime_column?: string; max_size_kb?: number; accept?: string };
   format?: 'number' | 'integer' | 'date' | 'datetime'; read_only?: Condition;
}
export interface ButtonSpec {
   name: string; label: string; hot?: boolean; action?: 'submit' | 'redirect' | 'close_dialog' | 'defined_by_da'; target?: Target;
   style?: string; confirm?: string; position?: string; condition?: Condition; authorization?: string;
}
export interface Condition {
   item_not_null?: string; item_null?: string; item_equals?: { item: string; value: string };
   request_equals?: string; request_in?: string[]; sql_expression?: string; sql_exists?: string; never?: true;
}
export interface AuthzSpec { name: string; type: string; source: string; evaluation?: string; error_msg?: string }
export interface ComputationSpec { item: string; point?: string; type: string; expression: string; condition?: Condition }
export interface ColumnSpec {
   name: string; label?: string; data_type?: string; is_pk?: boolean; hidden?: boolean; link?: Target; searchable?: boolean; sortable?: boolean; format?: 'number' | 'integer' | 'date' | 'datetime';
   /** interactive_grid: how the cell is edited, its list, whether it may be empty, longest text */
   edit?: GridEdit; lov?: LovSpec | string; required?: boolean; max_length?: number;
}
export const GRID_EDIT_TYPES = ['text', 'textarea', 'number', 'date', 'datetime', 'select', 'switch', 'display_only'] as const;
export type GridEdit = typeof GRID_EDIT_TYPES[number];
/** list / content_row / cards from SQL: text with #COLUMN# substitutions */
export interface DisplaySpec {
   title: string; subtitle?: string; body?: string; badge?: string; meta?: string; icon?: string; initials?: string;
   link?: Target; per_row?: 1 | 2 | 3 | 4;
   image?: { column: string; key: string; mime_column?: string; alt?: string; position?: 'top' | 'start'; fit?: 'cover' | 'contain' };
   actions?: { label: string; link: Target; icon?: string; style?: 'normal' | 'primary' | 'ghost' | 'danger'; authorization?: string }[];
   search?: string[];
   /** content_row: tick boxes whose row keys go into a hidden item */
   selection?: { item: string; key: string; multiple?: boolean };
}
/** a fixed entry of a list region */
export interface ListEntrySpec {
   label: string; description?: string; icon?: string; badge?: string; target?: Target; authorization?: string; condition?: Condition;
}
export const COLLECTION_TYPES = ['list', 'content_row', 'cards'] as const;
export interface RegionSpec {
   static_id: string; title?: string;
   type: 'static' | 'classic_report' | 'form' | 'interactive_report' | 'chart' | 'list' | 'content_row' | 'cards'
      | 'region_selector' | 'dynamic_content' | 'interactive_grid' | 'faceted_search'; template?: string;
   sort?: { column: string; dir?: 'asc' | 'desc' }; chart?: { type: 'bar' | 'pie' | 'line' | 'area' | 'stacked_bar'; format?: 'number' | 'integer'; value_label?: string; series?: { column: string; label: string }[] };
   display?: DisplaySpec; entries?: ListEntrySpec[];
   /** region_selector: the regions it switches between (tabs) or jumps to (scroll) */
   regions?: string[]; mode?: 'tabs' | 'scroll'; remember?: boolean;
   max_download_rows?: number;
   /** interactive_grid: which row operations users may do; each defaults to true */
   operations?: { insert?: GridOperation; update?: GridOperation; delete?: GridOperation };
   /** interactive_report: who may save reports; private defaults to true (signed-in users), public to false */
   saved_reports?: { private?: GridOperation; public?: GridOperation };
   /** interactive_grid: show only the rows of the row selected in this master grid */
   master?: { region: string; column: string };
   /** faceted_search: the region on this page whose rows the facets filter, and the facets */
   filtered_region?: string; facets?: FacetSpec[];
   col_span?: number; new_row?: boolean; source?: { sql?: string; table?: string; html?: string; plpgsql?: string };
   page_size?: number; empty_text?: string; columns?: ColumnSpec[]; items?: ItemSpec[]; buttons?: ButtonSpec[];
   condition?: Condition; authorization?: string;
}
/** A facet of a faceted_search region; its value lives in session state under its name (like a page item). */
export interface FacetSpec {
   name: string; label?: string; type: 'checkbox' | 'radio' | 'range' | 'search';
   column?: string; columns?: string[]; data_type?: 'number' | 'date';
   ranges?: { label: string; from?: string; to?: string }[]; manual?: boolean;
   lov?: string | LovSpec; order?: 'label' | 'count'; max_values?: number; format?: 'number' | 'integer' | 'date'; help?: string;
}
/** the regions a faceted search can filter: they read rows from source.sql */
export const FACET_TARGETS = ['interactive_report', 'classic_report', 'cards', 'content_row', 'list', 'chart'];
export interface ValidationSpec {
   name: string; type: string; expression?: string; error_msg?: string; item?: string; when_button?: string; condition?: Condition;
   /** static_id of an interactive_grid: the rule runs once per new or changed row of that grid; column = where the error shows */
   region?: string; column?: string;
}
/** a grid row operation: allowed, not offered, or only for users an authorization scheme allows */
export type GridOperation = boolean | { authorization: string };
export const GRID_OPERATIONS = ['insert', 'update', 'delete'] as const;
export interface ProcessSpec {
   name: string; point?: string; type: string; region?: string; code?: string;
   when_button?: string; success_msg?: string; error_msg?: string; condition?: Condition;
}
export interface BranchSpec { page: number; items?: Record<string, string>; clear_cache?: string; when_button?: string; condition?: Condition }
/** Dynamic actions: run in the browser when an item changes, a button is clicked or the page loads. */
export interface DaCondition {
   item_equals?: { item: string; value: string }; item_not_equals?: { item: string; value: string };
   item_in?: { item: string; values: string[] }; item_not_in?: { item: string; values: string[] };
   item_null?: string; item_not_null?: string;
}
export type DaActionType = 'show' | 'hide' | 'enable' | 'disable' | 'set_value' | 'clear' | 'refresh' | 'submit_page' | 'confirm'
   | 'execute_server_code' | 'focus' | 'alert' | 'trigger_event' | 'execute_javascript';
export interface DaActionSpec {
   action: DaActionType; items?: string[]; regions?: string[]; buttons?: string[];
   value?: string; from_item?: string; message?: string; request?: string; on_load?: boolean;
   code?: string; items_to_submit?: string[]; items_to_return?: string[];
   /** trigger_event */
   custom_event?: string;
   /** execute_javascript: a function the application's JavaScript registers with rpx.define */
   function?: string;
}
export type DaEvent = 'change' | 'click' | 'page_load' | 'key_release' | 'get_focus' | 'lose_focus' | 'after_refresh' | 'dialog_closed' | 'custom';
/** events that watch items */
export const DA_ITEM_EVENTS: DaEvent[] = ['change', 'key_release', 'get_focus', 'lose_focus'];
export interface DynamicActionSpec {
   name: string; event: DaEvent; items?: string[]; button?: string;
   /** after_refresh: the regions whose refresh runs it */
   regions?: string[];
   /** custom: the event's name */
   custom_event?: string;
   when?: DaCondition; actions?: DaActionSpec[]; else?: DaActionSpec[];
}
/** the application's JavaScript file: at most this many characters */
export const JAVASCRIPT_MAX = 262144;
/** the names the application's JavaScript registers with rpx.define('name', ...) */
export function jsFunctions(js: string | undefined): string[] {
   const out = new Set<string>();
   for (const m of (js ?? '').matchAll(/\brpx\s*\.\s*define\s*\(\s*(['"])([A-Za-z_][A-Za-z0-9_]{0,59})\1/g)) out.add(m[2]);
   return [...out];
}
/** actions that by default also run when the page loads, so the page starts in the right state */
export const DA_ON_LOAD_DEFAULT: DaActionType[] = ['show', 'hide', 'enable', 'disable'];
/** actions that may run on page load at all (refresh, submit and confirm on load would loop or nag) */
export const DA_ON_LOAD_ALLOWED: DaActionType[] = ['show', 'hide', 'enable', 'disable', 'set_value', 'clear'];
/** the item a DA condition reads */
export function daConditionItem(w: DaCondition): string {
   return w.item_equals?.item ?? w.item_not_equals?.item ?? w.item_in?.item ?? w.item_not_in?.item ?? w.item_null ?? w.item_not_null!;
}

export interface NavSpec {
   label: string; icon?: string; page?: number; url?: string; children?: NavSpec[]; authorization?: string; condition?: Condition;
}
export interface PageSpec {
   page: number; alias?: string; name: string; title?: string; requires_auth?: boolean; breadcrumb_parent?: number;
   regions?: RegionSpec[]; validations?: ValidationSpec[]; processes?: ProcessSpec[]; branches?: BranchSpec[];
   authorization?: string; computations?: ComputationSpec[]; mode?: 'normal' | 'modal'; dialog_size?: 'sm' | 'md' | 'lg';
   dynamic_actions?: DynamicActionSpec[];
}
export interface AppSpec {
   app: string; name: string; version?: string; parsing_schema: string; home_page?: number; timezone?: string;
   substitutions?: Record<string, string>; authentication?: string | AuthSpec; navigation?: NavSpec[]; pages: PageSpec[];
   authorization?: AuthzSpec[]; authorization_scheme?: string;
   application_items?: { name: string; protection?: string }[]; computations?: ComputationSpec[];
   lovs?: Record<string, LovSpec>;
   error_handling?: { constraints?: Record<string, string>; function?: string; hide_database_messages?: boolean };
   languages?: { primary: string; available?: string[] };
   theme?: ThemeSpec;
   /** the application's JavaScript file (see jsFunctions) */
   javascript?: string;
   translations?: Record<string, Record<string, string>>;
   text_messages?: Record<string, Record<string, string>>;
}

/** item types that take their choices from a list of values */
export const LOV_ITEM_TYPES = ['select', 'popup_lov', 'radio', 'checkbox_group'];
export interface OidcSpec {
   issuer: string; client_id: string; client_secret_env: string; scopes?: string; username_claim?: string;
   groups_claim?: string; allowed_domains?: string[]; provision?: boolean; button_label?: string;
}
export interface AuthSpec { scheme: 'builtin_accounts' | 'oidc' | 'no_auth'; oidc?: OidcSpec; allow_builtin?: boolean }

export function authOf(spec: AppSpec): AuthSpec {
   const a = spec.authentication ?? 'builtin_accounts';
   return typeof a === 'string' ? { scheme: a as AuthSpec['scheme'] } : a;
}

export class SpecError extends Error {
   readonly problems: string[];
   constructor(problems: string[]) {
      super(`Spec is invalid:\n  - ${problems.join('\n  - ')}`);
      this.problems = problems;
   }
}

const ajv = new Ajv({ allErrors: true, strict: false });
const validateSchema = ajv.compile(schema);

export function parseSpec(text: string): AppSpec {
   const doc = YAML.parse(text);
   if (!validateSchema(doc)) {
      throw new SpecError((validateSchema.errors ?? []).map(e => `${e.instancePath || '/'} ${e.message}`));
   }
   const spec = doc as unknown as AppSpec;
   checkSemantics(spec);
   return spec;
}

const NUM_RE = /^-?\d+(\.\d+)?$/, DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
/** faceted_search: the region it filters, facet names (like page items) and what each facet type needs */
function checkFacets(spec: AppSpec, page: PageSpec, byId: Map<string, RegionSpec>, itemPage: Map<string, number>, p: string[]): void {
   const filtered = new Map<string, string>();
   for (const r of page.regions ?? []) {
      const where = `page ${page.page} region ${r.static_id}`;
      if (r.type !== 'faceted_search') {
         if (r.filtered_region || r.facets) p.push(`${where}: filtered_region and facets only apply to faceted_search`);
         continue;
      }
      if (r.source || r.items?.length || r.columns?.length || r.buttons?.length) p.push(`${where}: a faceted_search has no source, items, columns or buttons (its facets are its fields)`);
      if (!r.filtered_region) p.push(`${where}: faceted_search needs filtered_region (the static_id of the region it filters)`);
      else {
         const t = byId.get(r.filtered_region);
         if (!t) p.push(`${where}: filtered_region "${r.filtered_region}" is not a region on this page`);
         else if (!FACET_TARGETS.includes(t.type) || !t.source?.sql) p.push(`${where}: filtered_region "${r.filtered_region}" must be a region that reads source.sql (${FACET_TARGETS.join(', ')})`);
         else if (filtered.has(r.filtered_region)) p.push(`${where}: region "${r.filtered_region}" is already filtered by ${filtered.get(r.filtered_region)}`);
         filtered.set(r.filtered_region, r.static_id);
      }
      if (!r.facets?.length) p.push(`${where}: faceted_search needs facets`);
      for (const f of r.facets ?? []) {
         const fw = `${where} facet ${f.name}`;
         if (itemPage.has(f.name)) p.push(`${fw}: name is used twice (facets share the item names of the app)`);
         itemPage.set(f.name, page.page);
         if (!f.name.startsWith(`P${page.page}_`)) p.push(`${fw}: facets are named like page items: P${page.page}_...`);
         const valueList = f.type === 'checkbox' || f.type === 'radio';
         if (f.type === 'search') {
            if (!f.columns?.length) p.push(`${fw}: a search facet needs columns (the columns it searches)`);
            if (f.column) p.push(`${fw}: a search facet names columns, not column`);
         } else {
            if (!f.column) p.push(`${fw}: a ${f.type} facet needs column`);
            if (f.columns) p.push(`${fw}: columns only apply to a search facet`);
         }
         for (const c of [f.column, ...(f.columns ?? [])]) if (c !== undefined && !/^[A-Za-z_][A-Za-z0-9_]*$/.test(c)) p.push(`${fw}: column "${c}" must be a plain column name of the query`);
         if (!valueList && (f.lov || f.order || f.max_values !== undefined)) p.push(`${fw}: lov, order and max_values only apply to checkbox and radio facets`);
         if (typeof f.lov === 'string' && !spec.lovs?.[f.lov]) p.push(`${fw}: shared lov "${f.lov}" is not defined in lovs`);
         if (f.type !== 'range' && (f.ranges || f.manual !== undefined || f.data_type)) p.push(`${fw}: ranges, manual and data_type only apply to a range facet`);
         if (f.type === 'range') {
            const re = f.data_type === 'date' ? DATE_RE : NUM_RE;
            for (const x of f.ranges ?? []) {
               if (x.from === undefined && x.to === undefined) p.push(`${fw}: range "${x.label}" needs from, to, or both`);
               for (const v of [x.from, x.to]) if (v !== undefined && !re.test(v)) p.push(`${fw}: range "${x.label}": ${v} is not ${f.data_type === 'date' ? 'a date (YYYY-MM-DD)' : 'a number (1000000 or 12.5)'}`);
               if (x.from !== undefined && x.to !== undefined && re.test(x.from) && re.test(x.to)
                  && (f.data_type === 'date' ? x.from >= x.to : Number(x.from) >= Number(x.to))) p.push(`${fw}: range "${x.label}": from must be below to`);
            }
            if (!f.ranges && f.manual === false) p.push(`${fw}: a range facet needs ranges, manual input, or both`);
         }
      }
   }
}

/** Rules JSON Schema cannot express: uniqueness and cross-references. */
/** languages: the primary one is offered; translations and messages only for offered languages */
function checkLanguages(spec: AppSpec, p: string[]): void {
   const primary = spec.languages?.primary ?? 'id';
   const available = spec.languages?.available ?? [primary];
   if (!available.includes(primary)) p.push(`languages.available must include the primary language "${primary}"`);
   for (const lang of Object.keys(spec.translations ?? {})) {
      if (lang === primary) p.push(`translations.${lang}: the spec is already written in the primary language; translate into the other languages`);
      else if (!available.includes(lang)) p.push(`translations.${lang}: "${lang}" is not in languages.available`);
   }
   for (const [name, texts] of Object.entries(spec.text_messages ?? {})) {
      for (const lang of Object.keys(texts)) if (!available.includes(lang)) p.push(`text_messages.${name}: "${lang}" is not in languages.available`);
      if (!(primary in texts)) p.push(`text_messages.${name}: needs a text in the primary language "${primary}"`);
   }
}

/** what rpx.applications.i18n holds (message names in upper case, as rpx_rt.msg looks them up) */
function i18nOf(spec: AppSpec): Record<string, unknown> {
   if (!spec.languages && !spec.translations && !spec.text_messages) return {};
   const primary = spec.languages?.primary ?? 'id';
   return { primary, available: spec.languages?.available ?? [primary], translations: spec.translations ?? {}, messages: spec.text_messages ?? {} };
}

function checkSemantics(spec: AppSpec): void {
   const p: string[] = [];
   checkLanguages(spec, p);
   p.push(...checkTheme(spec.theme));
   const jsSet = new Set(jsFunctions(spec.javascript));
   if (spec.javascript !== undefined) {
      if (spec.javascript.length > JAVASCRIPT_MAX) p.push(`javascript: longer than ${JAVASCRIPT_MAX / 1024} KB`);
      else {
         // compiled only, never run: a syntax error shows here rather than in every user's browser
         try { new vm.Script(spec.javascript, { filename: 'app.js' }); } catch (e) {
            const line = /app\.js:(\d+)/.exec(String((e as Error).stack ?? ''))?.[1];
            p.push(`javascript${line ? ` line ${line}` : ''}: ${(e as Error).message}`);
         }
      }
   }
   const pages = new Map<number, PageSpec>();
   const itemPage = new Map<string, number>();
   for (const page of spec.pages) {
      if (pages.has(page.page)) p.push(`page ${page.page}: duplicate page number`);
      pages.set(page.page, page);
      const regionIds = new Set<string>();
      for (const r of page.regions ?? []) {
         if (regionIds.has(r.static_id)) p.push(`page ${page.page}: duplicate region static_id "${r.static_id}"`);
         regionIds.add(r.static_id);
         if ((r.type === 'classic_report' || r.type === 'interactive_report' || r.type === 'chart') && !r.source?.sql) p.push(`page ${page.page} region ${r.static_id}: ${r.type} needs source.sql`);
         if ((r.type === 'chart') !== !!r.chart) p.push(`page ${page.page} region ${r.static_id}: chart settings belong to (and are required for) type chart`);
         if (r.sort && r.type !== 'interactive_report' && r.type !== 'interactive_grid') p.push(`page ${page.page} region ${r.static_id}: sort applies to interactive reports and grids`);
         if (r.sort && r.columns && !r.columns.some(c => c.name.toUpperCase() === r.sort!.column.toUpperCase())) p.push(`page ${page.page} region ${r.static_id}: sort column ${r.sort.column} is not a column`);
         if (r.type === 'chart' && (r.items?.length || r.buttons?.length || r.columns?.length)) p.push(`page ${page.page} region ${r.static_id}: a chart has no items, buttons or columns`);
         if (r.chart?.series) {
            const where = `page ${page.page} region ${r.static_id}`;
            if (r.chart.type === 'bar' || r.chart.type === 'pie') p.push(`${where}: chart.series is for line, area and stacked_bar (bar and pie take one value column)`);
            const seen = new Set<string>();
            for (const x of r.chart.series) {
               if (seen.has(x.column.toUpperCase())) p.push(`${where}: chart.series: column ${x.column} twice`);
               seen.add(x.column.toUpperCase());
            }
         }
         const where = `page ${page.page} region ${r.static_id}`;
         const collection = (COLLECTION_TYPES as readonly string[]).includes(r.type);
         if (collection) {
            if (r.items?.length || r.columns?.length) p.push(`${where}: a ${r.type} region has no items or columns`);
            if (r.source?.table || r.source?.html) p.push(`${where}: a ${r.type} region reads source.sql only`);
            if (r.type === 'list') {
               if (!!r.entries === !!r.source?.sql) p.push(`${where}: a list needs either source.sql (with display) or entries, not both`);
               if (r.source?.sql && !r.display) p.push(`${where}: a list from source.sql needs display`);
               if (r.entries && r.display) p.push(`${where}: display only applies to a list from source.sql; entries carry their own text`);
            } else {
               if (!r.source?.sql) p.push(`${where}: ${r.type} needs source.sql`);
               if (!r.display) p.push(`${where}: ${r.type} needs display (at least display.title)`);
               if (r.entries) p.push(`${where}: entries only apply to a list region`);
            }
            if (r.display?.per_row !== undefined && r.type !== 'cards') p.push(`${where}: display.per_row only applies to cards`);
            if (r.type === 'list' && (r.display?.image || r.display?.actions)) p.push(`${where}: display.image and display.actions apply to cards and content_row`);
            if (r.display?.image?.position && r.type === 'content_row') p.push(`${where}: display.image.position applies to cards (a content row always shows the image at the start)`);
            const dup = (r.display?.search ?? []).map(x => x.toUpperCase()).find((x, i, a) => a.indexOf(x) !== i);
            if (dup) p.push(`${where}: display.search names ${dup} twice`);
         } else {
            if (r.display) p.push(`${where}: display only applies to list, content_row and cards`);
            if (r.entries) p.push(`${where}: entries only apply to a list region`);
         }
         // dynamic content: HTML from a PL/pgSQL function body; region selector: tabs / jump links over other regions
         if (r.type === 'dynamic_content') {
            if (!r.source?.plpgsql) p.push(`${where}: dynamic_content needs source.plpgsql (a function body that returns the HTML)`);
            if (r.source?.sql || r.source?.table || r.source?.html) p.push(`${where}: dynamic_content reads source.plpgsql only`);
            if (r.columns?.length) p.push(`${where}: a dynamic_content region has no columns`);
         } else if (r.source?.plpgsql) {
            p.push(`${where}: source.plpgsql only applies to dynamic_content`);
         }
         if (r.type === 'region_selector') {
            if (!r.regions) p.push(`${where}: region_selector needs regions (the static_ids it shows)`);
            if (r.source || r.items?.length || r.columns?.length || r.buttons?.length) p.push(`${where}: a region_selector has no source, items, columns or buttons`);
            if (r.remember !== undefined && r.mode === 'scroll') p.push(`${where}: remember only applies to mode tabs`);
         } else if (r.regions || r.mode || r.remember !== undefined) {
            p.push(`${where}: regions, mode and remember only apply to region_selector`);
         }
         // interactive grid: rows of one table, edited in place; each column says how its cells are edited
         const gridCols = r.columns ?? [];
         if (r.type === 'interactive_grid') {
            if (!r.source?.table) p.push(`${where}: interactive_grid needs source.table (the table whose rows are edited)`);
            if (r.source?.sql || r.source?.html) p.push(`${where}: interactive_grid reads source.table only`);
            if (r.items?.length) p.push(`${where}: an interactive_grid has columns, not items`);
            if (!gridCols.length) p.push(`${where}: interactive_grid needs columns`);
            else if (!gridCols.some(c => c.is_pk)) p.push(`${where}: interactive_grid needs a column with is_pk: true (it identifies the row to change)`);
            const seen = new Set<string>();
            for (const c of gridCols) {
               const cw = `${where} column ${c.name}`;
               if (seen.has(c.name.toUpperCase())) p.push(`${cw}: duplicate column`);
               seen.add(c.name.toUpperCase());
               if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(c.name)) p.push(`${cw}: a grid column is a table column name (letters, digits, _)`);
               if (c.is_pk && c.edit && c.edit !== 'display_only') p.push(`${cw}: a primary key column is not edited (its value comes from the table)`);
               if (c.edit === 'select' && !c.lov) p.push(`${cw}: edit select needs lov`);
               if (c.lov && c.edit !== 'select') p.push(`${cw}: lov only applies to edit select`);
               if (typeof c.lov === 'string' && !spec.lovs?.[c.lov]) p.push(`${cw}: shared lov "${c.lov}" is not defined in lovs`);
               if (c.max_length !== undefined && c.edit && !['text', 'textarea'].includes(c.edit)) p.push(`${cw}: max_length only applies to text cells`);
               if (c.required && (c.is_pk || c.edit === 'display_only')) p.push(`${cw}: required only applies to edited cells`);
               // a link column opens another page for its row (padanan Link column): shown, never edited
               if (c.link && c.edit && c.edit !== 'display_only') p.push(`${cw}: a link column is not edited (leave out edit, or use display_only)`);
               if (c.link && (c.required || c.max_length !== undefined || c.lov)) p.push(`${cw}: a link column is not edited, so required, max_length and lov do not apply`);
            }
         } else if (gridCols.some(c => c.edit || c.lov || c.required !== undefined || c.max_length !== undefined)) {
            p.push(`${where}: edit, lov, required and max_length only apply to interactive_grid columns`);
         }
         if (r.operations && r.type !== 'interactive_grid') p.push(`${where}: operations only apply to interactive_grid`);
         if (r.saved_reports && r.type !== 'interactive_report' && r.type !== 'interactive_grid') p.push(`${where}: saved_reports only apply to interactive_report and interactive_grid`);
         if (r.master) {
            const mw = `${where} master`;
            const m = page.regions?.find(x => x.static_id === r.master!.region);
            if (r.type !== 'interactive_grid') p.push(`${mw}: master only applies to interactive_grid`);
            else if (r.master.region === r.static_id) p.push(`${mw}: a grid cannot be its own master`);
            else if (!m) p.push(`${mw}: region "${r.master.region}" is not on this page`);
            else if (m.type !== 'interactive_grid') p.push(`${mw}: region "${r.master.region}" is not an interactive_grid`);
            else if ((m.columns ?? []).filter(c => c.is_pk).length !== 1) p.push(`${mw}: region "${r.master.region}" needs exactly one is_pk column to be a master`);
            else {
               // a chain of masters must end: follow it and refuse a loop
               const seen = new Set([r.static_id]);
               for (let x: RegionSpec | undefined = m; x?.master; x = page.regions?.find(y => y.static_id === x!.master!.region)) {
                  if (seen.has(x.static_id)) { p.push(`${mw}: masters form a loop`); break; }
                  seen.add(x.static_id);
               }
            }
            const lc = gridCols.find(c => c.name.toUpperCase() === r.master!.column.toUpperCase());
            if (r.type === 'interactive_grid') {
               if (!lc) p.push(`${mw}: column "${r.master.column}" is not a column of this grid`);
               else if (lc.is_pk) p.push(`${mw}: column "${r.master.column}" is this grid's primary key; name the column that holds the master's key`);
            }
         }
         if (r.type === 'form') {
            if (!r.source?.table) p.push(`page ${page.page} region ${r.static_id}: form needs source.table`);
            if (!(r.items ?? []).some(i => i.source?.pk)) p.push(`page ${page.page} region ${r.static_id}: form needs an item with source.pk = true`);
         }
         for (const it of r.items ?? []) {
            if (itemPage.has(it.name)) p.push(`item ${it.name}: name is used twice (item names are unique per app)`);
            itemPage.set(it.name, page.page);
            if (!it.name.startsWith(`P${page.page}_`)) p.push(`item ${it.name}: page items must be named P${page.page}_...`);
            const lovItem = LOV_ITEM_TYPES.includes(it.type);
            if (it.lov && !lovItem) p.push(`item ${it.name}: lov only applies to ${LOV_ITEM_TYPES.join('/')}`);
            if (lovItem && !it.lov) p.push(`item ${it.name}: ${it.type} needs a lov`);
            if (typeof it.lov === 'string' && !spec.lovs?.[it.lov]) p.push(`item ${it.name}: shared lov "${it.lov}" is not defined in lovs`);
            if (it.cascade && !lovItem) p.push(`item ${it.name}: cascade only applies to items with a lov`);
            if ((it.on_value !== undefined || it.off_value !== undefined) && !['checkbox', 'switch'].includes(it.type)) {
               p.push(`item ${it.name}: on_value / off_value only apply to checkbox and switch`);
            }
            if ((it.on_value ?? 'Y') === (it.off_value ?? 'N')) p.push(`item ${it.name}: on_value and off_value must differ`);
            // display_only shows any format; an entry field takes the format of its own type
            const formatFor: Record<string, string[]> = { number: ['number', 'integer'], date: ['date'], datetime: ['datetime'] };
            if (it.format && it.type !== 'display_only' && !formatFor[it.type]?.includes(it.format)) {
               p.push(`item ${it.name}: format ${it.format} does not apply to a ${it.type} item (number: number/integer, date: date, datetime: datetime, display_only: any)`);
            }
            if (it.source && r.type !== 'form') p.push(`item ${it.name}: source.column only allowed inside a form region`);
            if (it.file && it.type !== 'file') p.push(`item ${it.name}: file settings only apply to a file item`);
            if (it.type === 'file') {
               // the upload goes into a bytea column of the form's table; there is no other place to keep it
               if (r.type !== 'form' || !it.source) p.push(`item ${it.name}: a file item belongs in a form region with source.column (a bytea column)`);
               if (it.source?.pk) p.push(`item ${it.name}: a file item cannot be the primary key`);
               if (it.default !== undefined) p.push(`item ${it.name}: a file item has no default`);
            }
            if (r.type === 'interactive_report') p.push(`item ${it.name}: interactive reports have their own search; put items in another region`);
         }
         const btn = new Set<string>();
         for (const b of r.buttons ?? []) {
            if (btn.has(b.name)) p.push(`page ${page.page}: duplicate button ${b.name}`);
            btn.add(b.name);
            if (b.action === 'redirect' && !b.target) p.push(`button ${b.name}: redirect needs target`);
            if (b.action === 'close_dialog' && page.mode !== 'modal') p.push(`button ${b.name}: close_dialog only makes sense on a modal page`);
            if (b.action === 'defined_by_da' && (b.target || b.confirm)) p.push(`button ${b.name}: a defined_by_da button has no target or confirm (use the dynamic action's confirm)`);
         }
      }
      const igDml = new Set<string>();
      for (const pr of page.processes ?? []) {
         const pw = `page ${page.page} process ${pr.name}`;
         const reg = pr.region === undefined ? undefined : (page.regions ?? []).find(r => r.static_id === pr.region);
         if (['form_init', 'form_dml'].includes(pr.type)) {
            if (!reg || reg.type !== 'form') p.push(`${pw}: region must name a form region`);
         }
         if (pr.type === 'plpgsql' && !pr.code) p.push(`${pw}: plpgsql needs code`);
         // a grid's row process: runs once per changed row when the grid is saved (padanan Editable Region)
         if (pr.type === 'ig_dml' && (!reg || reg.type !== 'interactive_grid')) p.push(`${pw}: ig_dml needs region, an interactive_grid on this page`);
         if (reg?.type === 'interactive_grid') {
            if (pr.type !== 'plpgsql' && pr.type !== 'ig_dml') p.push(`${pw}: a process on a grid is plpgsql (per row) or ig_dml (the grid's row saving)`);
            if (pr.point && pr.point !== 'after_submit') p.push(`${pw}: a grid row process runs when the grid is saved (point after_submit)`);
            if (pr.when_button) p.push(`${pw}: when_button does not apply to a grid row process (it runs when the grid is saved)`);
            if (pr.type === 'ig_dml') {
               if (igDml.has(reg.static_id)) p.push(`${pw}: grid ${reg.static_id} already has an ig_dml process`);
               igDml.add(reg.static_id);
            }
         }
      }
      for (const v of page.validations ?? []) {
         const vw = `page ${page.page} validation ${v.name}`;
         const itemRule = ['not_null', 'is_numeric', 'is_date', 'is_timestamp'].includes(v.type);
         if (!itemRule && !v.expression) p.push(`${vw}: needs expression`);
         if (v.type !== 'fn_returns_error' && !v.error_msg) p.push(`${vw}: needs error_msg`);
         if (v.region === undefined) {
            if (itemRule && !v.item) p.push(`${vw}: ${v.type} needs item`);
            if (v.column !== undefined) p.push(`${vw}: column only applies with region (a grid validation)`);
            continue;
         }
         // a grid validation: once per new or changed row, the row's columns as binds
         const grid = (page.regions ?? []).find(r => r.static_id === v.region);
         if (!grid || grid.type !== 'interactive_grid') { p.push(`${vw}: region must name an interactive_grid on this page`); continue; }
         if (v.item !== undefined) p.push(`${vw}: a grid validation names a column, not an item`);
         if (v.when_button !== undefined) p.push(`${vw}: when_button does not apply to a grid validation (the grid saves without a page button)`);
         if (itemRule && !v.column) p.push(`${vw}: ${v.type} needs column`);
         if (v.type === 'regex' && !v.column) p.push(`${vw}: regex needs column`);
         if (v.column !== undefined && !(grid.columns ?? []).some(c => c.name.toUpperCase() === v.column!.toUpperCase())) {
            p.push(`${vw}: column ${v.column} is not a column of grid ${v.region}`);
         }
      }
   }
   for (const page of spec.pages) {
      // a region belongs to one selector; in tabs mode it lives inside it, so its own place on the grid does not apply
      const owner = new Map<string, string>();
      const byId = new Map((page.regions ?? []).map(r => [r.static_id, r]));
      for (const sel of (page.regions ?? []).filter(r => r.type === 'region_selector')) {
         const where = `page ${page.page} region ${sel.static_id}`;
         for (const id of sel.regions ?? []) {
            const m = byId.get(id);
            if (!m) { p.push(`${where}: regions names ${id}, which is not a region on this page`); continue; }
            if (m.type === 'region_selector') p.push(`${where}: ${id} is a region_selector itself`);
            if (owner.has(id)) p.push(`${where}: ${id} is already shown by region_selector ${owner.get(id)}`);
            owner.set(id, sel.static_id);
            if (sel.mode !== 'scroll' && (m.col_span !== undefined || m.new_row !== undefined)) {
               p.push(`${where}: ${id} is shown as a tab, so its col_span / new_row do not apply (set them on the selector)`);
            }
            if (sel.mode === 'scroll' && !m.title) p.push(`${where}: ${id} needs a title (it is the link text)`);
            if (sel.mode !== 'scroll' && !m.title) p.push(`${where}: ${id} needs a title (it is the tab label)`);
         }
      }
      checkFacets(spec, page, byId, itemPage, p);
      const onPage = new Map<string, ItemSpec>();
      for (const r of page.regions ?? []) for (const it of r.items ?? []) onPage.set(it.name, it);
      // content row selection: a hidden item of this page, shown by the content row as boxes (one region per item)
      const selectionItems = new Set<string>();
      for (const r of page.regions ?? []) {
         const sel = r.display?.selection;
         if (!sel) continue;
         const where = `page ${page.page} region ${r.static_id}`;
         if (r.type !== 'content_row') { p.push(`${where}: display.selection applies to content_row`); continue; }
         const it = onPage.get(sel.item);
         if (!it) p.push(`${where}: display.selection.item ${sel.item} is not an item on page ${page.page}`);
         else {
            if (it.type !== 'hidden') p.push(`${where}: display.selection.item ${sel.item} must be a hidden item (the content row shows the boxes)`);
            if (it.protection === 'restricted' || it.protection === 'checksum_session') p.push(`${where}: display.selection.item ${sel.item}: leave protection out (the user changes the selection; the keys are checked against the query)`);
            if (it.source) p.push(`${where}: display.selection.item ${sel.item} cannot have a source column`);
         }
         if (selectionItems.has(sel.item)) p.push(`${where}: display.selection.item ${sel.item} is already the selection of another region`);
         selectionItems.add(sel.item);
      }
      for (const it of onPage.values()) {
         for (const parent of it.cascade ?? []) {
            if (parent === it.name) p.push(`item ${it.name}: cannot cascade from itself`);
            else if (!onPage.has(parent)) p.push(`item ${it.name}: cascade parent ${parent} is not an item on page ${page.page}`);
         }
      }
      // a cycle would reload forever in the browser
      const state = new Map<string, 1 | 2>();
      const visit = (n: string, path: string[]): void => {
         if (state.get(n) === 2) return;
         if (state.get(n) === 1) { p.push(`items ${[...path, n].join(' -> ')}: cascade forms a cycle`); return; }
         state.set(n, 1);
         for (const parent of onPage.get(n)?.cascade ?? []) if (onPage.has(parent)) visit(parent, [...path, n]);
         state.set(n, 2);
      };
      for (const n of onPage.keys()) visit(n, []);
      checkDynamicActions(page, onPage, p, jsSet);
   }
   const checkTarget = (where: string, t: Target) => {
      const target = pages.get(t.page);
      if (!target) { p.push(`${where}: target page ${t.page} does not exist`); return; }
      for (const name of Object.keys(t.items ?? {})) {
         if (itemPage.get(name) !== t.page) p.push(`${where}: item ${name} is not on page ${t.page}`);
      }
   };
   for (const page of spec.pages) {
      for (const r of page.regions ?? []) {
         for (const c of r.columns ?? []) if (c.link) checkTarget(`page ${page.page} column ${c.name}`, c.link);
         for (const b of r.buttons ?? []) if (b.target) checkTarget(`page ${page.page} button ${b.name}`, b.target);
         if (r.display?.link) checkTarget(`page ${page.page} region ${r.static_id} display.link`, r.display.link);
         for (const a of r.display?.actions ?? []) checkTarget(`page ${page.page} region ${r.static_id} action "${a.label}"`, a.link);
         for (const e of r.entries ?? []) if (e.target) checkTarget(`page ${page.page} region ${r.static_id} entry "${e.label}"`, e.target);
      }
      for (const b of page.branches ?? []) checkTarget(`page ${page.page} branch`, b);
      if (page.breadcrumb_parent !== undefined && !pages.has(page.breadcrumb_parent)) {
         p.push(`page ${page.page}: breadcrumb_parent ${page.breadcrumb_parent} does not exist`);
      }
   }
   const walkNav = (n: NavSpec[]) => n.forEach(e => {
      if (e.page !== undefined && !pages.has(e.page)) p.push(`navigation "${e.label}": page ${e.page} does not exist`);
      walkNav(e.children ?? []);
   });
   walkNav(spec.navigation ?? []);
   if (spec.home_page !== undefined && !pages.has(spec.home_page)) p.push(`home_page ${spec.home_page} does not exist`);
   const schemes = new Set<string>();
   for (const a of spec.authorization ?? []) {
      if (schemes.has(a.name)) p.push(`authorization ${a.name}: duplicate name`);
      schemes.add(a.name);
   }
   const authzRef = (where: string, name: string | undefined) => {
      if (name !== undefined && !schemes.has(name)) p.push(`${where}: authorization "${name}" is not defined`);
   };
   authzRef('authorization_scheme', spec.authorization_scheme);
   for (const ai of spec.application_items ?? []) {
      if (itemPage.has(ai.name)) p.push(`application item ${ai.name}: name is used twice (item names are unique per app)`);
      else if (/^P\d+_/.test(ai.name)) p.push(`application item ${ai.name}: P<n>_ names are reserved for page items`);
      itemPage.set(ai.name, -1);
   }
   for (const c of spec.computations ?? []) {
      if (!itemPage.has(c.item)) p.push(`computation on ${c.item}: item does not exist`);
      if (c.point && !['on_new_session', 'after_authentication', 'before_header'].includes(c.point)) {
         p.push(`computation on ${c.item}: application computations run on_new_session, after_authentication or before_header`);
      }
   }
   for (const page of spec.pages) {
      authzRef(`page ${page.page}`, page.authorization);
      for (const r of page.regions ?? []) {
         authzRef(`page ${page.page} region ${r.static_id}`, r.authorization);
         for (const it of r.items ?? []) authzRef(`item ${it.name}`, it.authorization);
         for (const b of r.buttons ?? []) authzRef(`page ${page.page} button ${b.name}`, b.authorization);
         for (const e of r.entries ?? []) authzRef(`page ${page.page} region ${r.static_id} entry "${e.label}"`, e.authorization);
         for (const a of r.display?.actions ?? []) authzRef(`page ${page.page} region ${r.static_id} action "${a.label}"`, a.authorization);
         for (const op of GRID_OPERATIONS) {
            const o = r.operations?.[op];
            if (typeof o === 'object') authzRef(`page ${page.page} region ${r.static_id} operations.${op}`, o.authorization);
         }
         for (const k of ['private', 'public'] as const) {
            const o = r.saved_reports?.[k];
            if (typeof o === 'object') authzRef(`page ${page.page} region ${r.static_id} saved_reports.${k}`, o.authorization);
         }
      }
      for (const c of page.computations ?? []) {
         const owner = itemPage.get(c.item);
         if (owner === undefined) p.push(`page ${page.page} computation on ${c.item}: item does not exist`);
         else if (owner !== page.page && owner !== -1) p.push(`page ${page.page} computation on ${c.item}: item belongs to page ${owner}`);
         if (c.point && !['before_header', 'after_submit'].includes(c.point)) p.push(`page ${page.page} computation on ${c.item}: page computations run before_header or after_submit`);
      }
   }
   const walkNavAuthz = (n: NavSpec[]) => n.forEach(e => { authzRef(`navigation "${e.label}"`, e.authorization); walkNavAuthz(e.children ?? []); });
   walkNavAuthz(spec.navigation ?? []);
   const auth = authOf(spec);
   if (auth.scheme === 'oidc' && !auth.oidc) p.push('authentication: scheme oidc needs an oidc block');
   if (auth.scheme !== 'oidc' && (auth.oidc || auth.allow_builtin !== undefined)) p.push('authentication: oidc / allow_builtin only apply to scheme oidc');
   if (p.length) throw new SpecError(p);
}

const DA_TARGETS: Record<DaActionType, { items?: 'any' | 'value' | 'control'; regions?: true; buttons?: true; need: string }> = {
   show: { items: 'any', regions: true, buttons: true, need: 'items, regions or buttons' },
   hide: { items: 'any', regions: true, buttons: true, need: 'items, regions or buttons' },
   enable: { items: 'control', buttons: true, need: 'items or buttons' },
   disable: { items: 'control', buttons: true, need: 'items or buttons' },
   set_value: { items: 'value', need: 'items' },
   clear: { items: 'value', need: 'items' },
   refresh: { regions: true, need: 'regions' },
   submit_page: { need: '' },
   confirm: { need: '' },
   execute_server_code: { need: '' },
   focus: { items: 'control', need: 'items' },
   alert: { need: '' },
   trigger_event: { need: '' },
   execute_javascript: { items: 'any', regions: true, need: '' },
};

function checkDynamicActions(page: PageSpec, onPage: Map<string, ItemSpec>, p: string[], js: Set<string>): void {
   const buttons = new Map<string, ButtonSpec>();
   for (const r of page.regions ?? []) for (const b of r.buttons ?? []) buttons.set(b.name, b);
   const regions = new Set((page.regions ?? []).map(r => r.static_id));
   const names = new Set<string>();
   for (const da of page.dynamic_actions ?? []) {
      const at = `page ${page.page} dynamic action "${da.name}"`;
      if (names.has(da.name)) p.push(`${at}: duplicate name`);
      names.add(da.name);
      const item = (where: string, n: string) => { if (!onPage.has(n)) p.push(`${at}: ${where} ${n} is not an item on page ${page.page}`); };
      if (DA_ITEM_EVENTS.includes(da.event)) {
         if (!da.items) p.push(`${at}: event ${da.event} needs items`);
         for (const n of da.items ?? []) item('item', n);
      } else if (da.items) p.push(`${at}: items only apply to events ${DA_ITEM_EVENTS.join(', ')}`);
      if (da.event === 'after_refresh') {
         if (!da.regions) p.push(`${at}: event after_refresh needs regions`);
         for (const r of da.regions ?? []) if (!regions.has(r)) p.push(`${at}: region ${r} is not a region on page ${page.page}`);
         // refreshing a region it watches would refresh it again, forever
         for (const a of [...da.actions ?? [], ...da.else ?? []]) {
            for (const r of a.action === 'refresh' ? a.regions ?? [] : []) if (da.regions?.includes(r)) p.push(`${at}: refreshes region ${r}, which runs it again`);
         }
      } else if (da.regions) p.push(`${at}: regions only apply to event after_refresh`);
      if (da.event === 'custom') {
         if (!da.custom_event) p.push(`${at}: event custom needs custom_event`);
         for (const a of [...da.actions ?? [], ...da.else ?? []]) {
            if (a.action === 'trigger_event' && a.custom_event === da.custom_event) p.push(`${at}: triggers ${da.custom_event}, which runs it again`);
         }
      } else if (da.custom_event !== undefined) p.push(`${at}: custom_event only applies to event custom`);
      if (da.event === 'click') {
         const b = da.button === undefined ? undefined : buttons.get(da.button);
         if (da.button === undefined) p.push(`${at}: event click needs button`);
         else if (!b) p.push(`${at}: button ${da.button} is not a button on page ${page.page}`);
         else if (b.action !== 'defined_by_da') p.push(`${at}: button ${da.button} must have action defined_by_da`);
      } else if (da.button !== undefined) p.push(`${at}: button only applies to event click`);
      if (da.when) item('condition item', daConditionItem(da.when));
      if (!da.actions?.length && !da.else?.length) p.push(`${at}: needs actions`);
      if (da.else?.length && !da.when) p.push(`${at}: else only applies with a when condition`);
      if (da.event === 'page_load' && [...da.actions ?? [], ...da.else ?? []].some(x => x.action === 'submit_page' || x.action === 'confirm')) {
         p.push(`${at}: a page_load action cannot submit_page or confirm (it would run on every load)`);
      }
      for (const a of [...da.actions ?? [], ...da.else ?? []]) {
         const t = DA_TARGETS[a.action];
         const where = `${at} action ${a.action}`;
         if (a.items && !t.items) p.push(`${where}: does not take items`);
         if (a.regions && !t.regions) p.push(`${where}: does not take regions`);
         if (a.buttons && !t.buttons) p.push(`${where}: does not take buttons`);
         if (t.need && !(a.items || a.regions || a.buttons)) p.push(`${where}: needs ${t.need}`);
         for (const n of a.items ?? []) {
            const it = onPage.get(n);
            if (!it) { item('item', n); continue; }
            if (t.items === 'value' && (['display_only', 'popup_lov'].includes(it.type) || (it.type === 'hidden' && it.protection !== 'unrestricted'))) {
               p.push(`${where}: item ${n} (${it.type}) cannot be changed in the browser`);
            }
            if (t.items === 'control' && ['display_only', 'hidden'].includes(it.type)) p.push(`${where}: item ${n} (${it.type}) has no field to ${a.action}`);
         }
         for (const r of a.regions ?? []) if (!regions.has(r)) p.push(`${where}: region ${r} is not a region on page ${page.page}`);
         for (const b of a.buttons ?? []) if (!buttons.has(b)) p.push(`${where}: button ${b} is not a button on page ${page.page}`);
         if ((a.value !== undefined || a.from_item !== undefined) && a.action !== 'set_value') p.push(`${where}: value / from_item only apply to set_value`);
         if (a.action === 'set_value' && (a.value === undefined) === (a.from_item === undefined)) p.push(`${where}: needs exactly one of value or from_item`);
         if (a.from_item !== undefined) item('from_item', a.from_item);
         if (a.message !== undefined && a.action !== 'confirm' && a.action !== 'alert') p.push(`${where}: message only applies to confirm and alert`);
         if ((a.action === 'confirm' || a.action === 'alert') && !a.message) p.push(`${where}: needs message`);
         if (a.action === 'focus' && (a.items?.length ?? 0) > 1) p.push(`${where}: focus takes exactly one item`);
         if (a.request !== undefined && a.action !== 'submit_page') p.push(`${where}: request only applies to submit_page`);
         if (a.custom_event !== undefined && a.action !== 'trigger_event') p.push(`${where}: custom_event only applies to trigger_event`);
         if (a.action === 'trigger_event' && !a.custom_event) p.push(`${where}: needs custom_event`);
         if (a.function !== undefined && a.action !== 'execute_javascript') p.push(`${where}: function only applies to execute_javascript`);
         if (a.action === 'execute_javascript') {
            if (!a.function) p.push(`${where}: needs function`);
            else if (!js.has(a.function)) p.push(`${where}: function ${a.function} is not registered in the application's javascript (rpx.define('${a.function}', ...))`);
         }
         if (a.code !== undefined && a.action !== 'execute_server_code') p.push(`${where}: code only applies to execute_server_code`);
         if (a.action === 'execute_server_code' && !a.code?.trim()) p.push(`${where}: needs code`);
         if (a.items_to_submit && a.action !== 'execute_server_code' && a.action !== 'refresh') {
            p.push(`${where}: items_to_submit only applies to execute_server_code and refresh`);
         }
         if (a.items_to_return && a.action !== 'execute_server_code') p.push(`${where}: items_to_return only applies to execute_server_code`);
         for (const n of a.items_to_submit ?? []) {
            const it = onPage.get(n);
            if (!it) item('items_to_submit', n);
            else if (it.type === 'display_only' || it.type === 'file' || (it.type === 'hidden' && it.protection !== 'unrestricted')) {
               p.push(`${where}: item ${n} (${it.type}) cannot be submitted from the browser`);
            }
         }
         for (const n of a.items_to_return ?? []) {
            const it = onPage.get(n);
            if (!it) item('items_to_return', n);
            else if (it.type === 'popup_lov' || it.type === 'file' || (it.type === 'hidden' && it.protection !== 'unrestricted')) {
               p.push(`${where}: item ${n} (${it.type}) cannot be returned to the browser`);
            }
         }
         if (a.action === 'submit_page') {
            const req = a.request ?? (da.event === 'click' ? da.button : undefined);
            if (!req) p.push(`${where}: needs request`);
            // a button's name as REQUEST would bypass that button's condition/authorization; only the DA's own button may be used
            else if (buttons.has(req) && !(da.event === 'click' && da.button === req)) p.push(`${where}: request ${req} is the name of another button`);
         }
         if (a.on_load !== undefined && !DA_ON_LOAD_ALLOWED.includes(a.action)) p.push(`${where}: on_load only applies to ${DA_ON_LOAD_ALLOWED.join('/')}`);
      }
   }
}

export interface ImportResult { appId: string; pages: number; regions: number; items: number; replaced: boolean }

/** Replace an application's metadata with the spec, in one transaction. Caller owns the transaction. */
export async function importSpec(c: pg.PoolClient, workspace: string, specText: string, importedBy: string): Promise<ImportResult> {
   const spec = parseSpec(specText);
   const hash = createHash('sha256').update(specText).digest('hex');

   const ws = await c.query('select id from rpx.workspaces where name = $1', [workspace]);
   if (!ws.rowCount) throw new SpecError([`workspace "${workspace}" does not exist`]);
   const wsId: string = ws.rows[0].id;
   const sch = await c.query('select 1 from rpx.workspace_schemas where workspace_id = $1 and schema_name = $2', [wsId, spec.parsing_schema]);
   if (!sch.rowCount) throw new SpecError([`schema "${spec.parsing_schema}" is not assigned to workspace "${workspace}"`]);

   const app = await c.query(
      `insert into rpx.applications (workspace_id, alias, name, version, parsing_schema, home_page_no, substitutions, globalization, spec_hash, error_handling, i18n, theme, javascript)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       on conflict (workspace_id, alias) do update
          set name = excluded.name, version = excluded.version, parsing_schema = excluded.parsing_schema
            , home_page_no = excluded.home_page_no, substitutions = excluded.substitutions
            , globalization = excluded.globalization, spec_hash = excluded.spec_hash, error_handling = excluded.error_handling
            , i18n = excluded.i18n, theme = excluded.theme, javascript = excluded.javascript
       returning id, (xmax <> 0) as replaced`,
      [wsId, spec.app, spec.name, spec.version ?? '1.0', spec.parsing_schema, spec.home_page ?? spec.pages[0].page,
       spec.substitutions ?? {}, { timezone: spec.timezone ?? 'Asia/Jakarta' }, hash, spec.error_handling ?? {}, i18nOf(spec), spec.theme ?? {}, spec.javascript?.trim() ? spec.javascript : null]);
   const appId: string = app.rows[0].id;

   // wipe the previous definition (sessions and their state survive)
   await c.query('delete from rpx.pages where app_id = $1', [appId]);
   await c.query('delete from rpx.items where app_id = $1', [appId]);
   await c.query('delete from rpx.processes where app_id = $1', [appId]);
   await c.query('delete from rpx.computations where app_id = $1', [appId]);
   await c.query('delete from rpx.nav_lists where app_id = $1', [appId]);
   await c.query('delete from rpx.auth_schemes where app_id = $1', [appId]);
   await c.query('delete from rpx.lovs where app_id = $1', [appId]);
   await c.query('delete from rpx.authz_schemes where app_id = $1', [appId]);

   // authorization schemes first: everything else refers to them by name
   const authzIds = new Map<string, string>();
   for (const a of spec.authorization ?? []) {
      const r = await c.query(
         `insert into rpx.authz_schemes (app_id, name, scheme_type, source, evaluation, error_msg)
          values ($1, $2, $3, $4, $5, $6) returning id`,
         [appId, a.name, a.type, a.source, a.evaluation ?? 'once_per_session',
          a.error_msg ?? 'Anda tidak memiliki akses ke bagian ini.']);
      authzIds.set(a.name, r.rows[0].id);
   }
   const authz = (name: string | undefined) => (name ? authzIds.get(name)! : null);

   // shared lists of values
   const lovIds = new Map<string, string>();
   for (const [name, l] of Object.entries(spec.lovs ?? {})) {
      const r = await c.query(
         `insert into rpx.lovs (app_id, name, lov_type, source, attributes) values ($1, $2, $3, $4, $5) returning id`,
         [appId, name, l.sql ? 'sql' : 'static', l.sql ?? null, { null_display: l.null_display ?? null }]);
      lovIds.set(name, r.rows[0].id);
      let seq = 10;
      for (const e of l.static ?? []) {
         await c.query('insert into rpx.lov_entries (lov_id, display_value, return_value, seq) values ($1, $2, $3, $4)',
            [r.rows[0].id, e.display, e.return, seq]);
         seq += 10;
      }
   }
   await c.query('update rpx.applications set authz_scheme_id = $2 where id = $1', [appId, authz(spec.authorization_scheme)]);

   for (const ai of spec.application_items ?? []) {
      await c.query(
         `insert into rpx.items (app_id, name, item_type, protection) values ($1, $2, 'app_item', $3)`,
         [appId, ai.name, ai.protection ?? 'restricted']);
   }
   const insertComputations = async (list: ComputationSpec[], pageId: string | null, defaultPoint: string) => {
      let seq = 10;
      for (const cp of list) {
         await c.query(
            `insert into rpx.computations (app_id, page_id, item_name, point, comp_type, expression, seq, condition)
             values ($1, $2, $3, $4, $5, $6, $7, $8)`,
            [appId, pageId, cp.item, cp.point ?? defaultPoint, cp.type, cp.expression, seq, cp.condition ?? null]);
         seq += 10;
      }
   };
   await insertComputations(spec.computations ?? [], null, 'on_new_session');

   const auth = authOf(spec);
   await c.query(`insert into rpx.auth_schemes (app_id, name, scheme_type, attributes, is_current) values ($1, 'default', $2, $3, true)`,
      [appId, auth.scheme, auth.scheme === 'oidc' ? { ...auth.oidc, allow_builtin: auth.allow_builtin ?? false } : {}]);

   if (spec.navigation?.length) {
      const nl = await c.query(`insert into rpx.nav_lists (app_id, name) values ($1, 'navigation_menu') returning id`, [appId]);
      const insertNav = async (entries: NavSpec[], parent: string | null) => {
         let seq = 10;
         for (const e of entries) {
            const r = await c.query(
               `insert into rpx.nav_entries (list_id, parent_id, label, icon, target, seq, authz_scheme_id, condition)
                values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
               [nl.rows[0].id, parent, e.label, e.icon ?? null, e.page !== undefined ? { page: e.page } : { url: e.url ?? '#' }, seq,
                authz(e.authorization), e.condition ?? null]);
            seq += 10;
            await insertNav(e.children ?? [], r.rows[0].id);
         }
      };
      await insertNav(spec.navigation, null);
   }

   let regions = 0, items = 0;
   for (const page of spec.pages) {
      const pg_ = await c.query(
         `insert into rpx.pages (app_id, page_no, alias, name, title, requires_auth, attributes, authz_scheme_id, page_mode)
          values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
         [appId, page.page, page.alias ?? null, page.name, page.title ?? null,
          auth.scheme === 'no_auth' ? false : page.requires_auth ?? true,
          { breadcrumb_parent: page.breadcrumb_parent ?? null, dialog_size: page.dialog_size ?? 'md' }, authz(page.authorization),
          page.mode ?? 'normal']);
      const pageId: string = pg_.rows[0].id;
      await insertComputations(page.computations ?? [], pageId, 'before_header');
      const regionIds = new Map<string, string>();
      let rseq = 10;
      for (const r of page.regions ?? []) {
         const sourceType = r.source?.sql ? 'sql' : r.source?.table ? 'table' : r.source?.plpgsql ? 'plpgsql_fn' : null;
         const source = r.source?.sql ?? r.source?.table ?? r.source?.html ?? r.source?.plpgsql ?? null;
         const reg = await c.query(
            `insert into rpx.regions (page_id, name, static_id, region_type, source_type, source, seq, grid, template, attributes, condition, authz_scheme_id)
             values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) returning id`,
            [pageId, r.title ?? r.static_id, r.static_id, r.type, sourceType, source, rseq,
             { col_span: r.col_span ?? 12, new_row: r.new_row ?? true }, r.template ?? 'standard',
             { title: r.title ?? null, page_size: r.page_size ?? 15, empty_text: r.empty_text ?? null, max_download_rows: r.max_download_rows ?? 10000,
               sort: r.sort ? { column: r.sort.column.toUpperCase(), dir: r.sort.dir ?? 'asc' } : null, chart: r.chart ?? null,
               display: r.display ?? null, entries: r.entries ?? null,
               operations: r.type === 'interactive_grid' && r.operations ? r.operations : null,
               saved_reports: (r.type === 'interactive_report' || r.type === 'interactive_grid') && r.saved_reports ? r.saved_reports : null,
               master: r.type === 'interactive_grid' && r.master ? { region: r.master.region, column: r.master.column.toUpperCase() } : null,
               faceted: r.type === 'faceted_search' ? { filtered_region: r.filtered_region, facets: r.facets ?? [] } : null,
               selector: r.type === 'region_selector'
                  ? { regions: r.regions ?? [], mode: r.mode ?? 'tabs', remember: r.mode === 'scroll' ? false : r.remember ?? true } : null },
             r.condition ?? null, authz(r.authorization)]);
         rseq += 10;
         regions++;
         const regionId: string = reg.rows[0].id;
         regionIds.set(r.static_id, regionId);
         let cseq = 10;
         for (const col of r.columns ?? []) {
            await c.query(
               `insert into rpx.region_columns (region_id, name, label, data_type, is_pk, hidden, link, seq, searchable, sortable, format_mask, edit)
                values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
               [regionId, col.name.toUpperCase(), col.label ?? col.name, col.data_type ?? 'text', col.is_pk ?? false,
                col.hidden ?? false, col.link ?? null, cseq, col.searchable ?? true, col.sortable ?? true, col.format ?? null,
                r.type === 'interactive_grid' && !col.is_pk
                   ? { type: col.edit ?? null, lov: typeof col.lov === 'string' ? { name: col.lov } : col.lov ?? null,
                       required: col.required ?? false, max_length: col.max_length ?? null }
                   : null]);
            cseq += 10;
         }
         let iseq = 10;
         for (const it of r.items ?? []) {
            await c.query(
               `insert into rpx.items (app_id, page_id, region_id, name, item_type, label, seq, grid, source, default_value
                                     , inline_lov, is_required, protection, attributes, condition, authz_scheme_id
                                     , lov_id, cascade_parents, format_mask)
                values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)`,
               [appId, pageId, regionId, it.name, it.type, it.label ?? null, iseq, { col_span: it.col_span ?? 12 },
                it.source ? { type: 'db_column', column: it.source.column.toLowerCase(), pk: it.source.pk ?? false } : null,
                it.default !== undefined ? { type: 'static', value: it.default } : null,
                typeof it.lov === 'object' ? it.lov : null, it.required ?? false,
                it.protection === 'restricted' ? 'restricted' : it.protection === 'unrestricted' ? 'unrestricted' : 'checksum_session',
                { help: it.help ?? null, placeholder: it.placeholder ?? null, max_length: it.max_length ?? null,
                  null_display: it.null_display ?? null, on_value: it.on_value ?? null, off_value: it.off_value ?? null,
                  inline: it.inline ?? false, read_only: it.read_only ?? null,
                  file: it.file ? { ...it.file, filename_column: it.file.filename_column?.toLowerCase(), mime_column: it.file.mime_column?.toLowerCase() } : null },
                it.condition ?? null, authz(it.authorization),
                typeof it.lov === 'string' ? lovIds.get(it.lov)! : null, it.cascade ?? [], it.format ?? null]);
            iseq += 10;
            items++;
         }
         let bseq = 10;
         for (const b of r.buttons ?? []) {
            await c.query(
               `insert into rpx.buttons (page_id, region_id, name, label, action, target, is_hot, position, confirm_msg, seq, attributes, condition, authz_scheme_id)
                values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
               [pageId, regionId, b.name, b.label, b.action ?? 'submit', b.target ?? null, b.hot ?? false,
                b.position ?? 'next', b.confirm ?? null, bseq, { style: b.style ?? 'normal' }, b.condition ?? null, authz(b.authorization)]);
            bseq += 10;
         }
      }
      let vseq = 10;
      for (const v of page.validations ?? []) {
         await c.query(
            `insert into rpx.validations (page_id, region_id, name, val_type, expression, error_msg, associated_item, when_button, seq, condition)
             values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
            [pageId, v.region ? regionIds.get(v.region) ?? null : null, v.name, v.type, v.expression ?? null, v.error_msg ?? 'Data tidak valid.',
             v.region ? v.column?.toUpperCase() ?? null : v.item ?? null, v.when_button ?? null, vseq, v.condition ?? null]);
         vseq += 10;
      }
      let pseq = 10;
      for (const pr of page.processes ?? []) {
         const point = pr.point ?? (pr.type === 'form_init' ? 'before_header' : 'after_submit');
         await c.query(
            `insert into rpx.processes (app_id, page_id, region_id, name, point, proc_type, code, when_button, success_msg, error_msg, seq, condition)
             values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
            [appId, pageId, pr.region ? regionIds.get(pr.region) ?? null : null, pr.name, point, pr.type, pr.code ?? null,
             pr.when_button ?? null, pr.success_msg ?? null, pr.error_msg ?? null, pseq, pr.condition ?? null]);
         pseq += 10;
      }
      let brseq = 10;
      for (const b of page.branches ?? []) {
         await c.query(
            `insert into rpx.branches (page_id, point, target, when_button, seq, condition) values ($1, 'after_submit', $2, $3, $4, $5)`,
            [pageId, { page: b.page, items: b.items ?? {}, clear_cache: b.clear_cache ?? null }, b.when_button ?? null, brseq, b.condition ?? null]);
         brseq += 10;
      }
      let dseq = 10;
      for (const da of page.dynamic_actions ?? []) {
         const d = await c.query(
            `insert into rpx.dynamic_actions (page_id, name, event, selection, client_condition, seq) values ($1, $2, $3, $4, $5, $6) returning id`,
            [pageId, da.name, da.event, da.items ? { items: da.items } : da.button ? { button: da.button } : da.regions ? { regions: da.regions }
               : da.custom_event ? { custom_event: da.custom_event } : {}, da.when ?? null, dseq]);
         dseq += 10;
         let aseq = 10;
         for (const [fire, list] of [[true, da.actions ?? []], [false, da.else ?? []]] as const) {
            for (const a of list) {
               const affected = a.items || a.regions || a.buttons ? { items: a.items, regions: a.regions, buttons: a.buttons } : null;
               await c.query(
                  `insert into rpx.da_actions (da_id, fire_when, action_type, affected, attributes, items_to_submit, items_to_return, seq)
                   values ($1, $2, $3, $4, $5, $6, $7, $8)`,
                  [d.rows[0].id, fire, a.action, affected, {
                     value: a.value, from_item: a.from_item, message: a.message, code: a.code,
                     custom_event: a.custom_event, function: a.function,
                     request: a.action === 'submit_page' ? a.request ?? da.button : undefined,
                     on_load: DA_ON_LOAD_ALLOWED.includes(a.action) ? a.on_load ?? DA_ON_LOAD_DEFAULT.includes(a.action) : undefined,
                  }, a.items_to_submit ?? [], a.items_to_return ?? [], aseq]);
               aseq += 10;
            }
         }
      }
   }

   // saved reports outlive an import (they are keyed by page and static id), except those of reports that are gone
   await c.query(
      `delete from rpx.saved_reports s
        where s.app_id = $1
          and not exists (select 1 from rpx.pages p join rpx.regions r on r.page_id = p.id
                           where p.app_id = s.app_id and p.page_no = s.page_no and r.static_id = s.region_sid
                             and r.region_type in ('interactive_report', 'interactive_grid'))`, [appId]);
   await c.query(
      `insert into rpx.app_versions (app_id, spec, spec_hash, engine_version, imported_by) values ($1, $2, $3, $4, $5)`,
      [appId, specText, hash, ENGINE_VERSION, importedBy]);
   await c.query(`select pg_notify('rpx_app_changed', $1)`, [appId]);
   return { appId, pages: spec.pages.length, regions, items, replaced: app.rows[0].replaced };
}

export function readSpecFile(path: string): string {
   return readFileSync(path, 'utf8');
}
