import type pg from 'pg';
import YAML from 'yaml';
import type {
   AppSpec, AuthzSpec, BranchSpec, ButtonSpec, ColumnSpec, ComputationSpec, Condition, DaActionSpec, DaActionType,
   DynamicActionSpec, ItemSpec, LovSpec, NavSpec, PageSpec, ProcessSpec, RegionSpec, ValidationSpec,
} from './import.ts';
import { DA_ON_LOAD_DEFAULT, ENGINE_VERSION, SpecError } from './import.ts';

// Export: rebuild the spec from the metadata tables (not from the last imported text), so that whatever changes
// the metadata later (the builder) can be exported, versioned and imported again. Values equal to what import
// would assume are left out, so an exported spec reads like a hand-written one.
//
// Contract (test/export.test.ts): import(export(app)) writes exactly the same metadata rows as the app had.

type Row = Record<string, any>;

/** Remove undefined / null keys (and empty objects or arrays) so the YAML stays small. */
function clean<T extends object>(o: T): T {
   for (const [k, v] of Object.entries(o)) {
      if (v === undefined || v === null || (Array.isArray(v) && !v.length)
          || (typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length)) {
         delete (o as Row)[k];
      }
   }
   return o;
}
const unless = <T>(v: T, dflt: T): T | undefined => (v === dflt ? undefined : v);
const cond = (c: unknown): Condition | undefined => (c ? (c as Condition) : undefined);

export async function exportSpec(c: pg.PoolClient | pg.Pool, workspace: string, alias: string): Promise<AppSpec> {
   const a = await c.query(
      `select a.* from rpx.applications a join rpx.workspaces w on w.id = a.workspace_id where w.name = $1 and a.alias = $2`,
      [workspace, alias]);
   if (!a.rowCount) throw new SpecError([`application "${alias}" does not exist in workspace "${workspace}"`]);
   const app: Row = a.rows[0];
   const q = async (sql: string) => (await c.query(sql, [app.id])).rows as Row[];

   const authzRows = await q('select * from rpx.authz_schemes where app_id = $1 order by name');
   const authzName = new Map(authzRows.map(r => [r.id as string, r.name as string]));
   const authzOf = (id: string | null) => (id ? authzName.get(id) : undefined);

   const lovRows = await q('select * from rpx.lovs where app_id = $1 order by name');
   const lovEntries = await q('select e.* from rpx.lov_entries e join rpx.lovs l on l.id = e.lov_id where l.app_id = $1 order by e.seq');
   const lovName = new Map(lovRows.map(r => [r.id as string, r.name as string]));

   const pages = await q('select * from rpx.pages where app_id = $1 order by page_no');
   const regions = await q('select r.* from rpx.regions r join rpx.pages p on p.id = r.page_id where p.app_id = $1 order by r.seq');
   const columns = await q(`select c.* from rpx.region_columns c join rpx.regions r on r.id = c.region_id
                            join rpx.pages p on p.id = r.page_id where p.app_id = $1 order by c.seq`);
   const items = await q('select * from rpx.items where app_id = $1 order by seq, name');
   const buttons = await q('select b.* from rpx.buttons b join rpx.pages p on p.id = b.page_id where p.app_id = $1 order by b.seq');
   const validations = await q('select v.* from rpx.validations v join rpx.pages p on p.id = v.page_id where p.app_id = $1 order by v.seq');
   const processes = await q('select * from rpx.processes where app_id = $1 order by seq');
   const branches = await q('select b.* from rpx.branches b join rpx.pages p on p.id = b.page_id where p.app_id = $1 order by b.seq');
   const computations = await q('select * from rpx.computations where app_id = $1 order by seq');
   const das = await q('select d.* from rpx.dynamic_actions d join rpx.pages p on p.id = d.page_id where p.app_id = $1 order by d.seq');
   const daActions = await q(`select x.* from rpx.da_actions x join rpx.dynamic_actions d on d.id = x.da_id
                              join rpx.pages p on p.id = d.page_id where p.app_id = $1 order by x.seq`);
   const auth = (await q('select * from rpx.auth_schemes where app_id = $1 and is_current'))[0];
   const navList = (await q(`select id from rpx.nav_lists where app_id = $1 and name = 'navigation_menu'`))[0];
   const nav = navList ? (await c.query('select * from rpx.nav_entries where list_id = $1 order by seq', [navList.id])).rows as Row[] : [];

   const computation = (r: Row, dfltPoint: string): ComputationSpec => clean({
      item: r.item_name, point: unless(r.point, dfltPoint), type: r.comp_type, expression: r.expression, condition: cond(r.condition),
   });

   const lov = (l: Row | null): LovSpec | undefined => (l ? clean({ static: l.static, sql: l.sql, null_display: l.null_display }) : undefined);

   const item = (r: Row): ItemSpec => {
      const at: Row = r.attributes ?? {};
      return clean({
         name: r.name, type: r.item_type, label: r.label ?? undefined,
         help: at.help, placeholder: at.placeholder, required: r.is_required || undefined,
         col_span: unless(r.grid?.col_span ?? 12, 12),
         source: r.source ? clean({ column: r.source.column, pk: r.source.pk || undefined }) : undefined,
         default: r.default_value?.value,
         lov: r.lov_id ? lovName.get(r.lov_id) : lov(r.inline_lov),
         protection: unless(r.protection, 'checksum_session'),
         max_length: at.max_length, authorization: authzOf(r.authz_scheme_id), condition: cond(r.condition),
         cascade: r.cascade_parents?.length ? r.cascade_parents : undefined,
         null_display: at.null_display, on_value: at.on_value, off_value: at.off_value, inline: at.inline || undefined,
         format: r.format_mask ?? undefined, read_only: cond(at.read_only),
         file: at.file ? clean({ ...at.file }) : undefined,
      } as ItemSpec);
   };

   const column = (r: Row): ColumnSpec => clean({
      name: r.name, label: unless(r.label, r.name), data_type: unless(r.data_type, 'text'), is_pk: r.is_pk || undefined,
      hidden: r.hidden || undefined, link: r.link ?? undefined, searchable: unless(r.searchable, true),
      sortable: unless(r.sortable, true), format: r.format_mask ?? undefined,
      ...(r.edit ? {
         edit: r.edit.type ?? undefined,
         lov: r.edit.lov ? (r.edit.lov.name ?? clean({ static: r.edit.lov.static?.map((e: Row) => ({ display: e.display, return: e.return })), sql: r.edit.lov.sql, null_display: r.edit.lov.null_display })) : undefined,
         required: r.edit.required || undefined, max_length: r.edit.max_length ?? undefined,
      } : {}),
   } as ColumnSpec);

   const button = (r: Row): ButtonSpec => clean({
      name: r.name, label: r.label, hot: r.is_hot || undefined, action: unless(r.action, 'submit'), target: r.target ?? undefined,
      style: unless(r.attributes?.style ?? 'normal', 'normal'), confirm: r.confirm_msg ?? undefined,
      position: unless(r.position, 'next'), condition: cond(r.condition), authorization: authzOf(r.authz_scheme_id),
   } as ButtonSpec);

   // jsonb keeps its own key order: write these back in the order a person writes them
   const targetOf = (t: Row | undefined) => t ? clean({ page: t.page, items: t.items, clear_cache: t.clear_cache ?? undefined }) : undefined;
   const displayOf = (d: Row | null | undefined) => d ? clean({
      title: d.title, subtitle: d.subtitle, body: d.body, badge: d.badge, meta: d.meta, icon: d.icon, initials: d.initials,
      link: targetOf(d.link), per_row: d.per_row,
      image: d.image ? clean({ column: d.image.column, key: d.image.key, mime_column: d.image.mime_column, alt: d.image.alt, position: d.image.position, fit: d.image.fit }) : undefined,
      actions: d.actions ? d.actions.map((a: Row) => clean({ label: a.label, link: targetOf(a.link), icon: a.icon, style: a.style, authorization: a.authorization })) : undefined,
      search: d.search,
      selection: d.selection ? clean({ item: d.selection.item, key: d.selection.key, multiple: d.selection.multiple }) : undefined,
   }) : undefined;
   const entryOf = (e: Row) => clean({
      label: e.label, description: e.description, icon: e.icon, badge: e.badge, target: targetOf(e.target),
      authorization: e.authorization, condition: e.condition ? cond(e.condition) : undefined,
   });
   const operationsOf = (o: Row | null | undefined) => o ? clean({
      insert: o.insert, update: o.update, delete: o.delete,
   }) : undefined;
   const facetOf = (f: Row) => clean({
      name: f.name, label: f.label, type: f.type, column: f.column, columns: f.columns, data_type: f.data_type,
      ranges: f.ranges ? f.ranges.map((x: Row) => clean({ label: x.label, from: x.from, to: x.to })) : undefined, manual: f.manual,
      lov: f.lov, order: f.order, max_values: f.max_values, format: f.format, help: f.help,
   });
   const region = (r: Row): RegionSpec => {
      const at: Row = r.attributes ?? {};
      const source = r.source === null ? undefined
         : r.source_type === 'sql' ? { sql: r.source } : r.source_type === 'table' ? { table: r.source }
         : r.source_type === 'plpgsql_fn' ? { plpgsql: r.source } : { html: r.source };
      const sel: Row | null = at.selector ?? null;
      return clean({
         static_id: r.static_id, title: at.title ?? undefined, type: r.region_type, template: unless(r.template, 'standard'),
         sort: at.sort ? clean({ column: at.sort.column, dir: unless(at.sort.dir, 'asc') }) : undefined,
         chart: at.chart ?? undefined, max_download_rows: unless(at.max_download_rows ?? 10000, 10000),
         col_span: unless(r.grid?.col_span ?? 12, 12), new_row: unless(r.grid?.new_row ?? true, true),
         source, display: displayOf(at.display), entries: at.entries ? at.entries.map(entryOf) : undefined,
         regions: sel ? sel.regions : undefined, mode: sel ? unless(sel.mode, 'tabs') : undefined,
         remember: sel && sel.mode !== 'scroll' ? unless(sel.remember, true) : undefined,
         operations: operationsOf(at.operations),
         saved_reports: at.saved_reports ? clean({ private: at.saved_reports.private, public: at.saved_reports.public }) : undefined,
         master: at.master ? { region: at.master.region, column: at.master.column } : undefined,
         filtered_region: at.faceted?.filtered_region ?? undefined,
         facets: at.faceted ? (at.faceted.facets as Row[]).map(facetOf) : undefined,
         page_size: unless(at.page_size ?? 15, 15), empty_text: at.empty_text ?? undefined,
         columns: columns.filter(x => x.region_id === r.id).map(column),
         items: items.filter(x => x.region_id === r.id).map(item),
         buttons: buttons.filter(x => x.region_id === r.id).map(button),
         condition: cond(r.condition), authorization: authzOf(r.authz_scheme_id),
      } as RegionSpec);
   };

   const daAction = (x: Row, button: string | undefined): DaActionSpec => {
      const at: Row = x.attributes ?? {};
      const type = x.action_type as DaActionType;
      return clean({
         action: type, items: x.affected?.items, regions: x.affected?.regions, buttons: x.affected?.buttons,
         value: at.value, from_item: at.from_item, message: at.message, code: at.code,
         custom_event: at.custom_event, function: at.function,
         items_to_submit: x.items_to_submit, items_to_return: x.items_to_return,
         request: at.request === undefined ? undefined : unless(at.request, button),
         on_load: at.on_load === undefined ? undefined : unless(at.on_load, DA_ON_LOAD_DEFAULT.includes(type)),
      } as DaActionSpec);
   };
   const dynamicAction = (d: Row): DynamicActionSpec => {
      const mine = daActions.filter(x => x.da_id === d.id);
      const button: string | undefined = d.selection?.button;
      return clean({
         name: d.name, event: d.event, items: d.selection?.items, button, regions: d.selection?.regions,
         custom_event: d.selection?.custom_event, when: d.client_condition ?? undefined,
         actions: mine.filter(x => x.fire_when).map(x => daAction(x, button)),
         else: mine.filter(x => !x.fire_when).map(x => daAction(x, button)),
      } as DynamicActionSpec);
   };

   const authScheme: string = auth?.scheme_type ?? 'builtin_accounts';
   const page = (p: Row): PageSpec => {
      const at: Row = p.attributes ?? {};
      const regionStatic = new Map(regions.filter(r => r.page_id === p.id).map(r => [r.id as string, r.static_id as string]));
      return clean({
         page: p.page_no, alias: p.alias ?? undefined, name: p.name, title: p.title ?? undefined,
         // import makes every page public under no_auth, so the flag only carries meaning otherwise
         requires_auth: authScheme === 'no_auth' ? undefined : unless(p.requires_auth, true),
         breadcrumb_parent: at.breadcrumb_parent ?? undefined, mode: unless(p.page_mode, 'normal'),
         dialog_size: unless(at.dialog_size ?? 'md', 'md'), authorization: authzOf(p.authz_scheme_id),
         regions: regions.filter(r => r.page_id === p.id).map(region),
         computations: computations.filter(x => x.page_id === p.id).map(x => computation(x, 'before_header')),
         validations: validations.filter(v => v.page_id === p.id).map(v => clean({
            name: v.name, type: v.val_type, expression: v.expression ?? undefined, error_msg: v.error_msg,
            item: v.region_id ? undefined : v.associated_item ?? undefined,
            region: v.region_id ? regionStatic.get(v.region_id) : undefined, column: v.region_id ? v.associated_item ?? undefined : undefined,
            when_button: v.when_button ?? undefined, condition: cond(v.condition),
         } as ValidationSpec)),
         processes: processes.filter(x => x.page_id === p.id).map(x => clean({
            name: x.name, point: unless(x.point, x.proc_type === 'form_init' ? 'before_header' : 'after_submit'), type: x.proc_type,
            region: x.region_id ? regionStatic.get(x.region_id) : undefined, code: x.code ?? undefined,
            when_button: x.when_button ?? undefined, success_msg: x.success_msg ?? undefined, error_msg: x.error_msg ?? undefined,
            condition: cond(x.condition),
         } as ProcessSpec)),
         branches: branches.filter(b => b.page_id === p.id).map(b => clean({
            page: b.target.page, items: b.target.items, clear_cache: b.target.clear_cache ?? undefined,
            when_button: b.when_button ?? undefined, condition: cond(b.condition),
         } as BranchSpec)),
         dynamic_actions: das.filter(d => d.page_id === p.id).map(dynamicAction),
      } as PageSpec);
   };

   const navTree = (parent: string | null): NavSpec[] => nav.filter(n => n.parent_id === parent).map(n => clean({
      label: n.label, icon: n.icon ?? undefined, page: n.target?.page, url: n.target?.page === undefined ? n.target?.url : undefined,
      children: navTree(n.id), authorization: authzOf(n.authz_scheme_id), condition: cond(n.condition),
   } as NavSpec));

   const authentication = (): AppSpec['authentication'] => {
      if (authScheme === 'builtin_accounts') return undefined;
      if (authScheme !== 'oidc') return authScheme;
      const { allow_builtin, ...oidc } = auth.attributes ?? {};
      return clean({ scheme: 'oidc' as const, oidc: clean(oidc), allow_builtin: allow_builtin || undefined });
   };

   const shared: Record<string, LovSpec> = {};
   for (const l of lovRows) {
      shared[l.name] = clean({
         static: l.lov_type === 'static' ? lovEntries.filter(e => e.lov_id === l.id).map(e => ({ display: e.display_value, return: e.return_value })) : undefined,
         sql: l.lov_type === 'sql' ? l.source : undefined,
         null_display: l.attributes?.null_display ?? undefined,
      });
   }

   return clean({
      app: app.alias, name: app.name, version: app.version, parsing_schema: app.parsing_schema,
      home_page: app.home_page_no, timezone: app.globalization?.timezone, substitutions: app.substitutions,
      authentication: authentication(),
      authorization_scheme: authzOf(app.authz_scheme_id),
      authorization: authzRows.map(r => clean({
         name: r.name, type: r.scheme_type, source: r.source, evaluation: unless(r.evaluation, 'once_per_session'),
         error_msg: unless(r.error_msg, 'Anda tidak memiliki akses ke bagian ini.'),
      } as AuthzSpec)),
      application_items: items.filter(i => i.item_type === 'app_item').map(i => clean({ name: i.name, protection: unless(i.protection, 'restricted') })),
      computations: computations.filter(x => x.page_id === null).map(x => computation(x, 'on_new_session')),
      lovs: shared,
      error_handling: app.error_handling && Object.keys(app.error_handling).length ? clean({
         constraints: app.error_handling.constraints && Object.keys(app.error_handling.constraints).length ? app.error_handling.constraints : undefined,
         function: app.error_handling.function, hide_database_messages: app.error_handling.hide_database_messages || undefined,
      }) : undefined,
      languages: app.i18n?.primary ? clean({ primary: app.i18n.primary, available: app.i18n.available }) : undefined,
      translations: app.i18n?.translations && Object.keys(app.i18n.translations).length ? app.i18n.translations : undefined,
      text_messages: app.i18n?.messages && Object.keys(app.i18n.messages).length ? app.i18n.messages : undefined,
      theme: app.theme && Object.keys(app.theme).length ? app.theme : undefined,
      javascript: app.javascript ?? undefined,
      navigation: navTree(null),
      pages: pages.map(page),
   } as AppSpec);
}

/** The spec as YAML, with a header saying where and when it came from. */
export function specToYaml(spec: AppSpec, from: { workspace: string; exportedBy: string; at?: Date }): string {
   const at = (from.at ?? new Date()).toISOString().replace(/\.\d+Z$/, 'Z');
   return `# ${spec.name}: diekspor dari pandawapex ${ENGINE_VERSION}, workspace ${from.workspace}, oleh ${from.exportedBy}, ${at}\n`
      + `# Impor lagi dengan: rpx app import <file> --ws <workspace>   (atau Builder > Aplikasi > Impor)\n${specYamlBody(spec)}`;
}

/** The YAML of a spec (or any parsed spec document) without the header: short maps and lists on one line. */
export function specYamlBody(spec: unknown): string {
   const doc = new YAML.Document(spec);
   // short maps and lists of scalars on one line ({ name: P2_ID, type: hidden, ... }), like a hand-written spec
   YAML.visit(doc, {
      Map(_, node) { if (fitsOnOneLine(node)) node.flow = true; },
      Seq(_, node) { if (fitsOnOneLine(node)) node.flow = true; },
   });
   return doc.toString({ lineWidth: 0, blockQuote: 'literal', flowCollectionPadding: true });
}

const FLOW_MAX = 110;
/** A map or list whose values are short scalars (or such small maps), not containing a line break, and short in total. */
function fitsOnOneLine(node: YAML.YAMLMap | YAML.YAMLSeq): boolean {
   const small = (n: unknown): boolean => {
      if (YAML.isScalar(n)) return typeof n.value !== 'string' || !n.value.includes('\n');
      if (YAML.isMap(n)) return n.items.every(p => small(p.value));
      if (YAML.isSeq(n)) return n.items.every(small);
      return false;
   };
   if (!small(node) || !node.items.length) return false;
   return JSON.stringify(node.toJSON()).length <= FLOW_MAX;
}
