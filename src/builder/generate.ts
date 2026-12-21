import YAML from 'yaml';
import type { ColumnInfo, ForeignKey, TableInfo } from './introspect.ts';

// Create App wizard (B3): turns the developer's choices into an application spec. Pure function, so the output can
// be tested without a browser; the spec goes through the same importer and checks as a hand-written one.
//
// Per chosen table: page 2n-1 is an interactive report, page 2n a modal form (when the table allows one).
// The report links each row to the form; the form inserts, updates and deletes through form_dml.

export interface CreateAppInput {
   name: string;
   alias: string;
   schema: string;          // parsing schema
   tables: TableInfo[];     // in the order chosen
   group?: string | null;   // limit the whole application to one group
}

const REPORT_COLUMNS_MAX = 12;
const SIMPLE = /^[a-z_][a-z0-9_$]*$/;
const ITEM = /^[A-Z][A-Z0-9_]{0,59}$/;

export function humanize(name: string): string {
   const words = name.replace(/[_$]+/g, ' ').trim().replace(/\s+/g, ' ');
   return words ? words[0].toUpperCase() + words.slice(1) : name;
}
const qi = (s: string) => (SIMPLE.test(s) ? s : `"${s.replace(/"/g, '""')}"`);
const slug = (s: string) => {
   const x = s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50);
   return /^[a-z]/.test(x) ? x : `t-${x}`.slice(0, 50);
};

const named = (c: ColumnInfo) => SIMPLE.test(c.name) && ITEM.test(c.name.toUpperCase().slice(0, 55));
/** a column a report or grid can show (a bytea column only goes into a form, as a file item) */
const usable = (c: ColumnInfo) => c.kind !== 'unsupported' && c.kind !== 'binary' && named(c);

// a bytea column's file name and type, when the table keeps them beside it: foto -> foto_nama, foto_mime
const FILE_NAME = ['nama', 'name', 'filename', 'file_name', 'nama_file'];
const FILE_MIME = ['mime', 'mimetype', 'mime_type', 'content_type', 'tipe', 'type'];
function fileColumns(t: TableInfo, bin: ColumnInfo): { filename_column?: string; mime_column?: string } {
   const text = t.columns.filter(c => (c.kind === 'text' || c.kind === 'longtext') && named(c) && !t.pk.includes(c.name) && !c.generated);
   const find = (suffixes: string[]) => text.find(c => suffixes.some(s => c.name === `${bin.name}_${s}`))?.name;
   const name = find(FILE_NAME), mime = find(FILE_MIME);
   return { ...(name ? { filename_column: name } : {}), ...(mime ? { mime_column: mime } : {}) };
}
/** the columns holding file names and types beside the table's bytea columns: the upload fills them, so reports and
 *  grids leave them out like the bytea itself */
function fileCompanions(t: TableInfo): Set<string> {
   return new Set(t.columns.filter(c => c.kind === 'binary' && named(c) && !c.generated)
      .flatMap(c => Object.values(fileColumns(t, c))));
}

function dataType(c: ColumnInfo): { data_type?: string; format?: string } {
   switch (c.kind) {
      case 'integer': return { data_type: 'number', format: 'integer' };
      case 'number': return { data_type: 'number', format: 'number' };
      case 'date': return { data_type: 'date', format: 'date' };
      case 'timestamp': return { data_type: 'timestamp', format: 'datetime' };
      case 'boolean': return { data_type: 'boolean' };
      default: return {};
   }
}

interface Built { pages: unknown[]; nav: unknown[]; lovs: Record<string, unknown> }

/** a page alias not in use yet */
export function uniqueAlias(base: string, used: Set<string>): string {
   let alias = slug(base);
   for (let n = 2; used.has(alias); n++) alias = `${slug(base).slice(0, 50)}-${n}`;
   used.add(alias);
   return alias;
}

/** Interactive Report page on a table; when formPage is given, rows link to it and an Add button opens it */
export function tableReportPage(t: TableInfo, page: number, o: { alias: string; label: string; formPage?: number }): Record<string, unknown> {
   const fkBy = new Map(t.fks.map(f => [f.column, f]));
   const companions = fileCompanions(t);
   const cols = t.columns.filter(c => usable(c) && !companions.has(c.name));
   // report columns: the key first, then the others in table order, at most REPORT_COLUMNS_MAX
   const shown = [...cols.filter(c => t.pk.includes(c.name)), ...cols.filter(c => !t.pk.includes(c.name))].slice(0, REPORT_COLUMNS_MAX);
   const joins: string[] = [];
   const select = shown.map((c, n) => {
      const fk = fkBy.get(c.name);
      if (fk && !t.pk.includes(c.name)) {
         const a = `r${n}`;
         joins.push(`left join ${qi(fk.refSchema)}.${qi(fk.refTable)} ${a} on ${a}.${qi(fk.refColumn)} = t.${qi(c.name)}`);
         return `coalesce(${a}.${qi(fk.display)}::text, t.${qi(c.name)}::text) as ${c.name}`;
      }
      return `t.${qi(c.name)}`;
   });
   const sql = [`select ${select.join('\n     , ')}`, `  from ${qi(t.schema)}.${qi(t.name)} t`, ...joins.map(j => `  ${j}`)].join('\n') + '\n';
   const form = o.formPage;
   const pkItems = form === undefined ? {} : Object.fromEntries(t.pk.map(p => [`P${form}_${p.toUpperCase()}`, `#${p.toUpperCase()}#`]));
   const columns = shown.map(c => {
      const fk = fkBy.get(c.name);
      const col: Record<string, unknown> = { name: c.name.toUpperCase(), label: fk && !t.pk.includes(c.name) ? humanize(fk.refTable) : humanize(c.name) };
      if (!(fk && !t.pk.includes(c.name))) Object.assign(col, dataType(c));
      if (t.pk.includes(c.name)) {
         col.is_pk = true;
         if (form !== undefined && c.name === t.pk[0]) col.link = { page: form, items: pkItems, clear_cache: String(form) };
      }
      return col;
   });
   const sortCol = shown.find(c => !t.pk.includes(c.name) && (c.kind === 'text' || c.kind === 'longtext')) ?? shown[0];
   return {
      page, alias: o.alias, name: o.label,
      regions: [{
         static_id: 'daftar', title: `Daftar ${o.label.toLowerCase()}`, type: 'interactive_report',
         empty_text: form !== undefined ? `Belum ada data. Tambahkan dengan tombol "Tambah".` : 'Belum ada data.',
         source: { sql }, columns,
         sort: { column: sortCol.name.toUpperCase() },
         ...(form !== undefined ? { buttons: [{ name: 'TAMBAH', label: 'Tambah', hot: true, action: 'redirect', position: 'header', target: { page: form, clear_cache: String(form) } }] } : {}),
      }],
   };
}

/** a shared list of values for a foreign key column (the referenced table's display column); reused when equal */
function fkLov(fk: ForeignKey, lovs: Record<string, unknown>): string {
   let lov = fk.refTable.toUpperCase().replace(/[^A-Z0-9_]/g, '_').slice(0, 50);
   if (!/^[A-Z]/.test(lov)) lov = `L_${lov}`;
   const sqlLov = `select ${qi(fk.display)}::text as d, ${qi(fk.refColumn)} as r from ${qi(fk.refSchema)}.${qi(fk.refTable)} order by 1`;
   let key = lov;
   for (let n = 2; lovs[key] && (lovs[key] as { sql?: string }).sql !== sqlLov; n++) key = `${lov}_${n}`;
   lovs[key] = { sql: sqlLov };
   return key;
}
/** a shared static list of values for an enum column */
function enumLov(t: TableInfo, c: ColumnInfo, lovs: Record<string, unknown>): string {
   const base = `${t.name}_${c.name}`.toUpperCase().slice(0, 55);
   const values = { static: c.enumValues.map(v => ({ display: v, return: v })) };
   let key = base;
   for (let n = 2; lovs[key] && JSON.stringify(lovs[key]) !== JSON.stringify(values); n++) key = `${base}_${n}`;
   lovs[key] = values;
   return key;
}

const GRID_COLUMNS_MAX = 12;
const GRID_COL = /^[a-z_][a-z0-9_]*$/;
const gridId = (s: string) => {
   const x = s.toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+/, '').slice(0, 50);
   return /^[a-z]/.test(x) ? x : `g_${x}`.slice(0, 50);
};

/** The columns of an interactive grid on a table: key first, then the others in table order; every required column
 *  is kept (a new row needs it), the rest up to GRID_COLUMNS_MAX. Each column is edited the way its type suggests. */
function gridColumns(t: TableInfo, lovs: Record<string, unknown>, link?: string): Record<string, unknown>[] {
   const required = (c: ColumnInfo) => c.notNull && !c.hasDefault && c.kind !== 'boolean' && !c.generated;
   const companions = fileCompanions(t);
   // a file's name and type columns stay out unless a new row cannot be saved without them
   const cols = t.columns.filter(c => usable(c) && GRID_COL.test(c.name) && (!companions.has(c.name) || required(c)));
   const keys = cols.filter(c => t.pk.includes(c.name));
   const others = cols.filter(c => !t.pk.includes(c.name) && c.name !== link);
   const room = Math.max(0, GRID_COLUMNS_MAX - keys.length - (link ? 1 : 0) - others.filter(required).length);
   const kept = new Set([...others.filter(required), ...others.filter(c => !required(c)).slice(0, room)]);
   const linkCol = link ? cols.find(c => c.name === link) : undefined;
   return [...keys, ...(linkCol ? [linkCol] : []), ...others.filter(c => kept.has(c))].map(c => gridColumnSpec(t, c, lovs, link));
}

/** The next column of the table that the grid does not show yet, as a grid column; null when it shows them all. */
export function nextGridColumn(t: TableInfo, shown: string[], lovs: Record<string, unknown>): Record<string, unknown> | null {
   const have = new Set(shown.map(x => x.toUpperCase()));
   const c = t.columns.find(x => usable(x) && GRID_COL.test(x.name) && !have.has(x.name.toUpperCase()));
   return c ? gridColumnSpec(t, c, lovs) : null;
}

function gridColumnSpec(t: TableInfo, c: ColumnInfo, lovs: Record<string, unknown>, link?: string): Record<string, unknown> {
   const required = (x: ColumnInfo) => x.notNull && !x.hasDefault && x.kind !== 'boolean' && !x.generated;
   const fk = t.fks.find(f => f.column === c.name);
   const col: Record<string, unknown> = { name: c.name.toUpperCase(), label: fk && !t.pk.includes(c.name) ? humanize(fk.refTable) : humanize(c.name) };
   if (t.pk.includes(c.name)) { col.is_pk = true; return col; }
   // the detail's link to its master is filled in by the grid itself
   if (c.name === link) { col.hidden = true; return col; }
   if (c.generated) { col.edit = 'display_only'; return col; }
   if (fk) Object.assign(col, { edit: 'select', lov: fkLov(fk, lovs) });
   else if (c.kind === 'enum') Object.assign(col, { edit: 'select', lov: enumLov(t, c, lovs) });
   else {
      switch (c.kind) {
         case 'integer': Object.assign(col, { edit: 'number', format: 'integer' }); break;
         case 'number': Object.assign(col, { edit: 'number', format: 'number' }); break;
         case 'date': col.edit = 'date'; break;
         case 'timestamp': col.edit = 'datetime'; break;
         case 'boolean': col.edit = 'switch'; break;
         case 'longtext': col.edit = 'textarea'; break;
         default: col.edit = 'text';
      }
      if (c.maxLength && (col.edit === 'text' || col.edit === 'textarea')) col.max_length = c.maxLength;
   }
   if (required(c)) col.required = true;
   return col;
}
const sortOf = (t: TableInfo, columns: Record<string, unknown>[]) => {
   const text = t.columns.find(c => !t.pk.includes(c.name) && (c.kind === 'text' || c.kind === 'longtext') && columns.some(x => x.name === c.name.toUpperCase()));
   return { column: String(text ? text.name.toUpperCase() : columns[0].name) };
};

/** The foreign key of `detail` that refers to the single-column key of `master`, if there is exactly one. */
export function detailLink(master: TableInfo, detail: TableInfo): ForeignKey | null {
   if (master.pk.length !== 1) return null;
   const fks = detail.fks.filter(f => f.refSchema === master.schema && f.refTable === master.name && f.refColumn === master.pk[0]
      && GRID_COL.test(f.column) && !detail.pk.includes(f.column));
   return fks.length === 1 ? fks[0] : null;
}

/** Interactive Grid page on a table; with a detail table, a second grid shows the rows of the selected row. */
export function tableGridPage(t: TableInfo, page: number, o: { alias: string; label: string; lovs: Record<string, unknown>; detail?: TableInfo }): Record<string, unknown> {
   const sid = gridId(`grid_${t.name}`);
   const columns = gridColumns(t, o.lovs);
   const regions: Record<string, unknown>[] = [{
      // with a detail grid, the master is named after its table: the detail says "Departemen: Riset"
      static_id: sid, title: o.detail ? humanize(t.name) : o.label, type: 'interactive_grid', page_size: 15, sort: sortOf(t, columns),
      empty_text: 'Belum ada data. Tambahkan dengan tombol "Tambah baris".', source: { table: `${t.schema}.${t.name}` }, columns,
   }];
   const d = o.detail;
   const fk = d ? detailLink(t, d) : null;
   if (d && fk) {
      let did = gridId(`grid_${d.name}`);
      if (did === sid) did = gridId(`${did}_detail`);
      const dcols = gridColumns(d, o.lovs, fk.column);
      regions.push({
         static_id: did, title: humanize(d.name), type: 'interactive_grid', page_size: 10, sort: sortOf(d, dcols),
         empty_text: 'Belum ada data. Tambahkan dengan tombol "Tambah baris".', source: { table: `${d.schema}.${d.name}` },
         master: { region: sid, column: fk.column.toUpperCase() }, columns: dcols,
      });
   }
   return { page, alias: o.alias, name: o.label, regions };
}

/** Form page on a table (insert, update, delete). returnPage: where the form goes after saving or cancelling. */
export function tableFormPage(t: TableInfo, page: number, o: { alias: string; label: string; returnPage: number; modal: boolean; lovs: Record<string, unknown> }): Record<string, unknown> {
   const { lovs } = o;
   const fkBy = new Map(t.fks.map(f => [f.column, f]));
   const cols = t.columns.filter(c => usable(c) || (c.kind === 'binary' && named(c) && !t.pk.includes(c.name)));
   const item = (c: ColumnInfo) => `P${page}_${c.name.toUpperCase()}`;
   const items: Record<string, unknown>[] = [];
   for (const c of cols.filter(x => t.pk.includes(x.name))) items.push({ name: item(c), type: 'hidden', source: { column: c.name, pk: true } });
   // a bytea column becomes a file item; the columns holding its file name and type are filled by the upload
   const files = new Map(cols.filter(c => c.kind === 'binary' && !c.generated).map(c => [c.name, fileColumns(t, c)]));
   const companions = new Set([...files.values()].flatMap(f => [f.filename_column, f.mime_column]).filter(Boolean));
   const editable = cols.filter(c => !t.pk.includes(c.name) && !c.generated && !companions.has(c.name));
   for (const c of editable) {
      const fk = fkBy.get(c.name);
      const it: Record<string, unknown> = { name: item(c), label: fk ? humanize(fk.refTable) : humanize(c.name) };
      if (files.has(c.name)) {
         const f = files.get(c.name)!;
         Object.assign(it, { type: 'file', col_span: 12 }, Object.keys(f).length ? { file: f } : {});
         if (c.notNull && !c.hasDefault) it.required = true;
         it.source = { column: c.name };
         items.push(it);
         continue;
      }
      if (fk) {
         Object.assign(it, { type: 'select', lov: fkLov(fk, lovs), null_display: `- Pilih ${humanize(fk.refTable).toLowerCase()} -` });
      } else if (c.kind === 'enum') {
         Object.assign(it, { type: 'select', lov: enumLov(t, c, lovs), null_display: '- Pilih -' });
      } else {
         switch (c.kind) {
            case 'integer': it.type = 'number'; break;
            // numeric/decimal: typed and shown as 7.250.000 or 1.234,5; integer columns stay plain (a year or a code is not 2.026)
            case 'number': Object.assign(it, { type: 'number', format: 'number' }); break;
            case 'date': it.type = 'date'; break;
            case 'timestamp': it.type = 'datetime'; break;
            case 'boolean': Object.assign(it, { type: 'switch', on_value: 'Y', off_value: 'N' }); break;
            case 'longtext': it.type = 'textarea'; break;
            default: it.type = 'text';
         }
      }
      if (c.notNull && !c.hasDefault && c.kind !== 'boolean') it.required = true;
      it.col_span = c.kind === 'longtext' ? 12 : 6;
      if (c.maxLength && (it.type === 'text' || it.type === 'textarea')) it.max_length = c.maxLength;
      it.source = { column: c.name };
      items.push(it);
   }
   const firstPk = item(cols.find(c => c.name === t.pk[0])!);
   const what = o.label.toLowerCase();
   return {
      page, alias: o.alias, name: `Form ${what}`, breadcrumb_parent: o.returnPage,
      ...(o.modal ? { mode: 'modal', ...(editable.length > 8 ? { dialog_size: 'lg' } : {}) } : {}),
      regions: [{
         static_id: 'form', title: o.label, type: 'form', source: { table: `${t.schema}.${t.name}` }, items,
         buttons: [
            o.modal
               ? { name: 'BATAL', label: 'Batal', action: 'close_dialog', style: 'ghost' }
               : { name: 'BATAL', label: 'Batal', action: 'redirect', style: 'ghost', target: { page: o.returnPage } },
            { name: 'HAPUS', label: 'Hapus', style: 'danger', confirm: `Hapus data ${what} ini?`, condition: { item_not_null: firstPk } },
            { name: 'SIMPAN', label: 'Simpan', hot: true },
         ],
      }],
      processes: [
         { name: 'ambil_data', type: 'form_init', region: 'form' },
         { name: 'simpan_data', type: 'form_dml', region: 'form', success_msg: `Data ${what} tersimpan.` },
         ...(o.modal ? [{ name: 'tutup', type: 'close_dialog' }] : []),
      ],
      branches: [{ page: o.returnPage }],
   };
}

function tablePages(t: TableInfo, report: number, lovs: Record<string, unknown>, usedAliases: Set<string>): Built {
   const form = report + 1;
   const withForm = t.build === 'form';
   const label = humanize(t.name);
   const alias = uniqueAlias(t.name, usedAliases);
   usedAliases.add(`${alias}-form`);
   const reportPage = tableReportPage(t, report, { alias, label, formPage: withForm ? form : undefined });
   if (!withForm) return { pages: [reportPage], nav: [{ label, icon: 'list', page: report }], lovs };
   const formPage = tableFormPage(t, form, { alias: `${alias}-form`, label, returnPage: report, modal: true, lovs });
   return { pages: [reportPage, formPage], nav: [{ label, icon: 'list', page: report }], lovs };
}

export function generateApp(input: CreateAppInput): Record<string, unknown> {
   const spec: Record<string, unknown> = {
      app: input.alias, name: input.name, version: '1.0', parsing_schema: input.schema, home_page: 1,
   };
   if (input.group) {
      spec.authorization = [{ name: 'akses_aplikasi', type: 'group_member', source: input.group, error_msg: `Aplikasi ini hanya untuk anggota grup ${input.group}.` }];
      spec.authorization_scheme = 'akses_aplikasi';
   }
   const tables = input.tables.filter(t => t.build !== 'none');
   if (!tables.length) {
      spec.pages = [{
         page: 1, name: 'Beranda', title: input.name,
         regions: [{ static_id: 'selamat_datang', title: 'Selamat datang', type: 'static',
            source: { html: '<p>Halaman ini masih kosong. Ubah spec aplikasi untuk menambahkan region, item, dan halaman.</p>' } }],
      }];
      return spec;
   }
   const lovs: Record<string, unknown> = {};
   const pages: unknown[] = [];
   const nav: unknown[] = [];
   const aliases = new Set<string>();
   tables.forEach((t, i) => {
      const b = tablePages(t, 2 * i + 1, lovs, aliases);
      pages.push(...b.pages);
      nav.push(...b.nav);
   });
   if (Object.keys(lovs).length) spec.lovs = lovs;
   spec.navigation = nav;
   spec.pages = pages;
   return spec;
}

export function specText(spec: Record<string, unknown>, by: string): string {
   return `# ${String(spec.name)}: dibuat dengan wizard builder oleh ${by}\n${YAML.stringify(spec, { lineWidth: 0 })}`;
}
