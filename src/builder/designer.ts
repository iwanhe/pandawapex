import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import YAML from 'yaml';
import { attrIf, html, raw, type SafeHtml } from '../engine/html.ts';
import { HttpError } from '../engine/runtime.ts';
import { alert, icon } from '../engine/templates.ts';
import { exportSpec, specToYaml } from '../spec/export.ts';
import { FACET_TARGETS, jsFunctions, SpecError, type AppSpec, type DynamicActionSpec, type PageSpec } from '../spec/import.ts';
import schema from '../spec/spec.schema.json' with { type: 'json' };
import { applyRowOp, daFormHtml, daYaml, DA_EVENTS, draftFromBody, draftFromDa, draftToDa, focusAfter, type DaDraft } from './da-editor.ts';
import type { BuilderContext } from './routes.ts';
import { setFlash, StaleVersion, takeFlash, type DevSession, type Flash } from './session.ts';
import { appUrl, runUrl, shell, specTermsHtml } from './views.ts';
import { nextGridColumn } from './generate.ts';
import { listTables } from './introspect.ts';
import { lockHeldByOther, lockOf, type PageLock } from './locks.ts';
import { pageToolsHtml } from './layout.ts';

// S06 Page Designer (B5, flow F03) and S13 application properties.
// Left: the page as a tree (regions with their items, buttons and columns; validations, processes, branches, computations).
// Right: a property editor for the selected component, generated from spec.schema.json, so every attribute the spec
// knows can be edited; nested structures (conditions, links, lists) are edited as small YAML blocks.
// Saving exports the application spec, changes the one component, and imports it again: same checks as an import,
// one more entry in the version history. A version token (the spec hash) stops two developers from overwriting each other.

type Json = Record<string, unknown>;
type Schema = { type?: string; enum?: string[]; $ref?: string; properties?: Record<string, Schema>; required?: string[]; description?: string; oneOf?: Schema[]; items?: Schema; additionalProperties?: unknown; minimum?: number; maximum?: number };
const DEFS = (schema as unknown as { definitions: Record<string, Schema> }).definitions;
const ROOT = schema as unknown as Schema;
const PAGE_DEF = ROOT.properties!.pages!.items!;

function resolve(s: Schema): Schema {
   let x = s;
   for (let n = 0; x.$ref && n < 10; n++) x = DEFS[x.$ref.replace('#/definitions/', '')];
   return x;
}
const isScalar = (s: Schema) => { const r = resolve(s); return !!r.enum || r.type === 'string' || r.type === 'integer' || r.type === 'boolean' || r.type === 'number'; };

// ---------------------------------------------------------------- property fields

type FieldKind = 'text' | 'code' | 'int' | 'bool' | 'enum' | 'yaml';
interface Field { key: string; label: string; kind: FieldKind; options?: string[]; required: boolean; help?: string; choices?: Choice[] }
/** a text property picked from what the page holds (a region's static id), shown as a list instead of a text box */
interface Choice { value: string; label: string }

const LABELS: Record<string, string> = {
   page: 'Nomor halaman', alias: 'Alias', name: 'Nama', title: 'Judul', requires_auth: 'Perlu login', breadcrumb_parent: 'Induk breadcrumb',
   authorization: 'Otorisasi', mode: 'Mode', dialog_size: 'Ukuran dialog', static_id: 'Static ID', type: 'Jenis', template: 'Template',
   col_span: 'Lebar kolom (1–12)', new_row: 'Mulai baris baru', 'source.sql': 'Sumber: query SQL', 'source.table': 'Sumber: tabel',
   'source.html': 'Sumber: HTML', 'source.column': 'Sumber: kolom', 'source.pk': 'Primary key', page_size: 'Baris per halaman',
   empty_text: 'Teks bila kosong', condition: 'Kondisi', max_download_rows: 'Batas baris unduhan', 'sort.column': 'Urut kolom',
   'sort.dir': 'Urut arah', 'chart.type': 'Jenis grafik', 'chart.format': 'Format angka', 'chart.value_label': 'Label nilai', 'chart.series': 'Seri grafik',
   label: 'Label', help: 'Bantuan', placeholder: 'Placeholder', required: 'Wajib diisi', default: 'Nilai default', lov: 'Daftar pilihan (LOV)',
   protection: 'Proteksi', max_length: 'Panjang maksimal', cascade: 'Bergantung pada item', null_display: 'Teks pilihan kosong',
   on_value: 'Nilai aktif', off_value: 'Nilai nonaktif', inline: 'Sebaris', format: 'Format', read_only: 'Hanya baca bila',
   hot: 'Tombol utama', action: 'Aksi', target: 'Tujuan', style: 'Gaya', confirm: 'Pesan konfirmasi', position: 'Posisi',
   data_type: 'Tipe data', is_pk: 'Primary key', hidden: 'Disembunyikan', link: 'Link', searchable: 'Bisa dicari', sortable: 'Bisa diurutkan',
   expression: 'Ekspresi', error_msg: 'Pesan error', item: 'Item', when_button: 'Hanya untuk tombol', point: 'Titik eksekusi',
   region: 'Region', code: 'Kode PL/pgSQL', success_msg: 'Pesan sukses', items: 'Isi item tujuan', clear_cache: 'Kosongkan cache halaman',
   version: 'Versi', parsing_schema: 'Skema parsing', home_page: 'Halaman beranda', timezone: 'Zona waktu', substitutions: 'Substitution strings',
   authentication: 'Autentikasi', navigation: 'Menu navigasi', authorization_scheme: 'Otorisasi aplikasi', application_items: 'Application items',
   computations: 'Computations aplikasi', lovs: 'Daftar pilihan bersama (LOV)', dynamic_actions: 'Dynamic actions',
   error_handling: 'Penanganan error',
   languages: 'Bahasa', translations: 'Terjemahan', text_messages: 'Pesan teks',
   'display.title': 'Tampilan: judul', 'display.subtitle': 'Tampilan: subjudul', 'display.body': 'Tampilan: isi',
   'display.badge': 'Tampilan: badge', 'display.meta': 'Tampilan: keterangan kecil', 'display.icon': 'Tampilan: ikon',
   'display.initials': 'Tampilan: inisial', 'display.link': 'Tampilan: link', 'display.per_row': 'Kartu per baris',
   'display.image': 'Tampilan: gambar', 'display.actions': 'Tampilan: tombol aksi', 'display.search': 'Tampilan: kolom yang dicari', 'display.selection': 'Tampilan: pilihan baris',
   edit: 'Cara mengedit sel (grid)', entries: 'Entri list', regions: 'Region yang ditampilkan', remember: 'Ingat tab terakhir',
   'source.plpgsql': 'Sumber: kode PL/pgSQL (mengembalikan HTML)', operations: 'Operasi baris (grid)', saved_reports: 'Laporan tersimpan (IR, grid)', column: 'Kolom grid',
   'master.region': 'Grid master', 'master.column': 'Kolom penghubung ke master',
   filtered_region: 'Region yang disaring', facets: 'Facet',
   'file.filename_column': 'Berkas: kolom nama berkas', 'file.mime_column': 'Berkas: kolom tipe (MIME)',
   'file.max_size_kb': 'Berkas: ukuran maksimal (KB)', 'file.accept': 'Berkas: tipe yang diterima',
};
// help in the builder's language; the schema's own descriptions are written for spec authors
const HELP: Record<string, string> = {
   languages: 'Bahasa aplikasi. primary: bahasa teks di spec ini (mis. id). available: bahasa yang bisa dipilih pengguna, termasuk primary, mis. [id, en]. Pengguna memilih di kanan atas; tanpa pilihan, bahasa browser yang dipakai.',
   translations: 'Per bahasa: teks asli → terjemahannya. Lebih mudah diisi di halaman Terjemahan (beranda aplikasi → Terjemahan).',
   text_messages: 'Teks bernama untuk kode dan HTML: NAMA: { id: ..., en: ... }. Dibaca dengan rpx_rt.msg(\'NAMA\', nilai...) di PL/pgSQL atau &APP_TEXT$NAMA. di teks; %0, %1, ... diganti nilai yang diberikan.',
   error_handling: 'Pesan yang dibaca pengguna saat proses, simpan grid, atau kode dynamic action ditolak database. constraints: nama constraint → pesan. function: kode PL/pgSQL yang membaca rpx_rt.error() (code, message, constraint, table, component, page) dan mengembalikan pesan, atau null. hide_database_messages: true = pesan database diganti kode referensi. Contoh di Panduan Pengguna, bagian Penanganan error.',
   dynamic_actions: 'Aksi yang berjalan di browser saat item berubah, tombol diklik atau halaman dibuka (show/hide, enable/disable, set_value, clear, refresh, confirm, submit_page, execute_server_code). Contoh dan daftar lengkapnya ada di Panduan Pengguna, bagian Dynamic actions.',
   cascade: 'Daftar item induk, mis. [P4_DEPTNO]. Bila induk berubah, pilihan item ini dimuat ulang dan nilainya dikosongkan.',
   null_display: 'Teks pilihan kosong pada select atau popup LOV.',
   on_value: 'Checkbox/switch: nilai saat aktif (bawaan Y).', off_value: 'Checkbox/switch: nilai saat nonaktif (bawaan N).',
   inline: 'Radio/checkbox group: pilihan berjajar ke samping.',
   format: 'Display only dan kolom report: cara nilai ditampilkan. Item number (number/integer), date (date), datetime (datetime): diketik dan ditampilkan seperti dibaca, mis. 7.250.000 atau 13-12-2026.',
   'file.filename_column': 'Item file: kolom teks di tabel form untuk nama berkas. Nama ini menjadi tautan unduh di form.',
   'file.mime_column': 'Item file: kolom teks untuk tipe berkas yang dikirim browser (mis. image/png). Dipakai saat berkas diunduh.',
   'file.max_size_kb': 'Item file: berkas lebih besar dari ini ditolak dengan pesan. Bawaan 2048 (2 MB), paling besar 20480 (20 MB).',
   'file.accept': 'Item file: tipe yang diterima, seperti atribut accept HTML: .pdf,.docx atau image/*. Kosong = semua tipe.',
   read_only: 'Bila kondisi ini terpenuhi, item tampil sebagai teks dan nilai kirimannya diabaikan. Contoh: item_not_null: P2_ID',
   condition: 'Komponen hanya tampil/jalan bila kondisi terpenuhi. Contoh: item_not_null: P2_ID, atau request_in: [SIMPAN, HAPUS]',
   'sort.column': 'Interactive Report: urutan awal sampai pengguna memilih yang lain.',
   'chart.type': 'bar dan pie: query mengembalikan label, nilai. line (garis), area, dan stacked_bar (batang bertumpuk): label, lalu satu kolom per seri (paling banyak 8).',
   'chart.value_label': 'Arti nilai pada grafik, mis. Jumlah atau Rp. Pada garis/area/batang bertumpuk tampil di atas sumbu nilai.',
   'chart.series': 'Garis, area, batang bertumpuk: kolom nilai yang digambar, urut, dengan namanya. Contoh:\n- { column: masuk, label: Karyawan masuk }\n- { column: keluar, label: Karyawan keluar }\nKosong = semua kolom sesudah label, dengan nama kolom query.',
   expression: 'sql_*: ekspresi atau query SQL; regex: pola; fn_boolean: body PL/pgSQL yang mengembalikan boolean; fn_returns_error: body yang mengembalikan teks error atau null.',
   mode: 'Halaman: modal = dibuka sebagai dialog di atas halaman pemanggil. Region selector: tabs = satu region tampil sekaligus (bawaan); scroll = tautan yang melompat ke region, semua tetap tampil di tempatnya.',
   saved_reports: 'Interactive report dan interactive grid: siapa yang boleh menyimpan laporan. Bawaan: pribadi boleh untuk setiap pengguna yang masuk, publik tidak. Contoh:\nprivate: true\npublic: { authorization: pengelola_sdm }\nLaporan utama selalu disimpan oleh developer workspace dari halaman aplikasi.',
   operations: 'Interactive grid: operasi yang boleh dilakukan pengguna. Bawaan semuanya boleh. Contoh:\ninsert: true\nupdate: true\ndelete: { authorization: admin_sdm }\nfalse = tidak ditawarkan; { authorization: … } = hanya untuk pengguna yang lolos skema itu.',
   region: 'Proses form: static_id region form. Proses plpgsql atau ig_dml dengan static_id interactive grid: proses per baris, dijalankan saat grid disimpan, sekali untuk setiap baris yang ditambah, diubah, atau dihapus, dengan kolom baris sebagai bind (:GAJI) dan :APEX$ROW_STATUS (C, U, atau D). ig_dml = penyimpanan baris grid itu sendiri (tanpa kode: insert/update/delete bawaan; dengan kode: kode yang menyimpan). Validasi: static_id interactive grid di halaman ini; validasi dijalankan untuk setiap baris baru atau berubah saat grid disimpan, dengan :APEX$ROW_STATUS (C atau U).',
   code: 'plpgsql: blok PL/pgSQL; item halaman sebagai bind (:P1_ITEM). Proses per baris grid: kolom baris sebagai bind (:NAMA) dan :APEX$ROW_STATUS. ig_dml: boleh kosong (insert/update/delete bawaan) atau kode yang menyimpan satu baris grid.',
   column: 'Validasi grid: kolom tempat pesan error ditampilkan; not_null, regex, dan is_* memeriksa nilai kolom ini.',
   'master.region': 'Grid detail: static_id interactive grid lain di halaman ini. Grid ini hanya menampilkan baris untuk baris yang dipilih di grid master, dan baris baru otomatis masuk ke baris itu. Kosongkan bila bukan grid detail.',
   'master.column': 'Grid detail: kolom grid ini yang berisi primary key baris master (mis. DEPTNO). Kolom ini diisi otomatis, tidak diedit pengguna.',
   filtered_region: 'Faceted search: region di halaman ini yang barisnya disaring (interactive report, classic report, kartu, content row, list dari query, atau grafik).',
   facets: 'Faceted search: daftar facet, sesuai urutan tampil. Nama facet seperti nama item (P8_F_DEPT); nilainya ada di session state dan bisa dipakai sebagai bind. Contoh:\n- { name: P8_DEPARTEMEN, label: Departemen, type: checkbox, column: DEPARTEMEN }\n- { name: P8_CARI, label: Cari, type: search, columns: [NAMA, JABATAN] }\n- { name: P8_GAJI, label: Gaji, type: range, column: GAJI, ranges: [{ label: Di bawah 7 juta, to: "7000000" }] }\nJenis: checkbox (beberapa nilai), radio (satu nilai), range (dari–sampai angka atau tanggal, data_type: date), search (teks).',
   edit: 'Interactive grid: jenis isian saat sel diedit. Kosong = mengikuti tipe kolom di tabel (angka, tanggal, switch untuk boolean, teks). display_only = tampil saja.',
   regions: 'Region selector: static_id region lain di halaman ini, sesuai urutan tab, mis. [per_jabatan, sorotan]. Judul region menjadi label tab.',
   remember: 'Region selector (tabs): browser mengingat tab yang terakhir dipilih di halaman ini (bawaan ya).',
   'source.plpgsql': 'Dynamic content: body fungsi PL/pgSQL yang mengembalikan HTML region (return …;). Escape nilai dari tabel dengan rpx_rt.esc(nilai).', lov: 'Nama LOV bersama (mis. DEPARTEMEN) atau definisi langsung: sql: select tampil, nilai from …',
   target: 'Contoh: page: 2 dengan items: { P2_ID: "#ID#" }', link: 'Contoh: page: 2, items: { P2_ID: "#ID#" }, clear_cache: "2". Di interactive grid, kolom link tampil sebagai tautan dan tidak diedit.',
   lovs: 'Daftar pilihan bersama, dipakai item lewat namanya.', authentication: 'builtin_accounts, no_auth, atau scheme: oidc dengan pengaturan oidc.',
   items: 'Nilai yang diisikan ke item halaman tujuan, mis. P2_ID: "&P1_ID."',
   'display.title': 'List, content row, kartu dari query: teks dengan #KOLOM#, mis. #NAMA#. Wajib bila memakai tampilan.',
   'display.subtitle': 'Mis. #JABATAN# · #DEPARTEMEN#', 'display.badge': 'Teks kecil di kanan, mis. #JUMLAH# orang',
   'display.icon': 'Nama ikon (users, building-2, briefcase, …) atau #KOLOM# yang berisi nama ikon.',
   'display.initials': 'Bila tanpa ikon: huruf awal dua kata pertama, mis. #NAMA#.',
   'display.link': 'Contoh: page: 2, items: { P2_ID: "#ID#" }, clear_cache: "2". Judul menjadi link; bila halaman tujuan tidak boleh dibuka pengguna, judul tampil sebagai teks.',
   'display.per_row': 'Kartu: jumlah kartu per baris di layar lebar (bawaan 3). Di ponsel selalu satu.',
   'display.image': 'Kartu dan content row: gambar dari kolom bytea query. Contoh: { column: FOTO, key: EMPNO, mime_column: FOTO_MIME, alt: "Foto #NAMA#" }. key = kolom penanda baris (biasanya primary key). Kartu: position top (bawaan) atau start; fit cover (bawaan) atau contain.',
   'display.actions': 'Kartu dan content row: sampai 3 tombol per kartu/baris. Contoh: - { label: Ubah, icon: pencil, link: { page: 2, items: { P2_ID: "#ID#" } }, authorization: nama_aturan }. style: primary, ghost, danger. Tombol ke halaman yang tidak boleh dibuka pengguna tidak tampil.',
   'display.search': 'Kotak cari di atas region: kolom query yang dicari, mis. [NAMA, JABATAN]. Pencarian diingat per sesi.',
   'display.selection': 'Content row: kotak centang per baris. Contoh: { item: P11_PILIH, key: EMPNO }. item = item hidden di halaman ini yang menampung kunci baris terpilih (dipisah titik dua). multiple: false = pilih satu baris (tombol radio).',
   entries: 'List dengan entri tetap (bukan dari query). Contoh:\n- { label: Karyawan, icon: users, target: { page: 1 } }\n- { label: Tambah, icon: user-plus, target: { page: 2 }, authorization: pengelola_sdm }',
};
const CODE_KEYS = new Set(['source.sql', 'source.html', 'source.plpgsql', 'code', 'expression']);
const SPLIT = new Set(['display', 'chart']);
const humanize = (k: string) => { const w = k.replace(/[._]+/g, ' '); return w[0].toUpperCase() + w.slice(1); };

function fieldsFor(def: Schema, exclude: string[]): Field[] {
   const out: Field[] = [];
   const req = new Set(def.required ?? []);
   for (const [key, raw0] of Object.entries(def.properties ?? {})) {
      if (exclude.includes(key)) continue;
      const s = resolve(raw0);
      const add = (k: string, sc: Schema, required: boolean) => {
         const r = resolve(sc);
         const kind: FieldKind = r.enum ? 'enum' : r.type === 'boolean' ? 'bool' : r.type === 'integer' ? 'int'
            : r.type === 'string' ? (CODE_KEYS.has(k) ? 'code' : 'text') : 'yaml';
         out.push({ key: k, label: LABELS[k] ?? humanize(k), kind, options: r.enum, required, help: HELP[k] });
      };
      // a small object of plain values (source, sort, chart) is shown as separate fields; so is display, whose link is YAML
      if (s.type === 'object' && s.properties && !s.oneOf && (SPLIT.has(key) || Object.values(s.properties).every(isScalar))) {
         for (const [sub, ss] of Object.entries(s.properties)) add(`${key}.${sub}`, ss, false);
      } else {
         add(key, raw0, req.has(key));
      }
   }
   return out;
}

function getPath(o: Json, k: string): unknown {
   const [a, b] = k.split('.');
   return b === undefined ? o[a] : (o[a] as Json | undefined)?.[b];
}
function setPath(o: Json, k: string, v: unknown): void {
   const [a, b] = k.split('.');
   if (b === undefined) { if (v === undefined) delete o[a]; else o[a] = v; return; }
   const sub = { ...((o[a] as Json | undefined) ?? {}) };
   if (v === undefined) delete sub[b]; else sub[b] = v;
   if (Object.keys(sub).length) o[a] = sub; else delete o[a];
}

function valuesOf(o: Json, fields: Field[]): Record<string, string> {
   const v: Record<string, string> = {};
   for (const f of fields) {
      const x = getPath(o, f.key);
      if (x === undefined || x === null) v[f.key] = '';
      else if (f.kind === 'yaml') v[f.key] = YAML.stringify(x, { lineWidth: 0 }).trimEnd();
      else v[f.key] = String(x);
   }
   return v;
}

/** the submitted values applied to a copy of the component; children and unknown keys are kept */
function applyValues(o: Json, fields: Field[], values: Record<string, string>): { obj: Json; errors: Record<string, string> } {
   const obj = structuredClone(o);
   const errors: Record<string, string> = {};
   for (const f of fields) {
      const raw0 = (values[f.key] ?? '').replace(/\r\n/g, '\n');
      const text = f.kind === 'code' ? raw0.replace(/\s+$/, '') : raw0.trim();
      if (!text) {
         if (f.required) errors[f.key] = `${f.label} wajib diisi.`;
         setPath(obj, f.key, undefined);
         continue;
      }
      switch (f.kind) {
         case 'int':
            if (!/^-?\d+$/.test(text)) { errors[f.key] = `${f.label} harus bilangan bulat.`; break; }
            setPath(obj, f.key, Number(text)); break;
         case 'bool': setPath(obj, f.key, text === 'true'); break;
         case 'enum':
         {
            // an enum may hold numbers (cards per row): keep the option's own type
            const opt = f.options?.find(o => String(o) === text);
            if (f.options && opt === undefined) { errors[f.key] = `${f.label}: pilihan tidak dikenal.`; break; }
            setPath(obj, f.key, opt ?? text); break;
         }
         case 'yaml':
            try { setPath(obj, f.key, YAML.parse(text)); } catch (e) { errors[f.key] = `${f.label}: YAML tidak valid (${(e as Error).message.split('\n')[0]}).`; }
            break;
         default: setPath(obj, f.key, f.kind === 'code' ? raw0.replace(/\s+$/, '') + (raw0.includes('\n') ? '\n' : '') : text);
      }
   }
   return { obj, errors };
}

function fieldHtml(f: Field, value: string, error: string | undefined): SafeHtml {
   const id = `f-${f.key.replace(/\./g, '-')}`;
   const describedBy = [f.help || f.kind === 'yaml' ? `${id}-help` : '', error ? `${id}-err` : ''].filter(Boolean).join(' ');
   const aria = raw(`${error ? ' aria-invalid="true"' : ''}${describedBy ? ` aria-describedby="${describedBy}"` : ''}`);
   const name = `f.${f.key}`;
   const label = html`<label class="r-label" for="${id}">${f.label}${f.required ? html` <span class="r-label__req" aria-hidden="true">*</span>` : ''} <span class="r-prop-key">${f.key}</span></label>`;
   let control: SafeHtml;
   if (f.choices) {
      // a value the page no longer has stays selectable, so saving does not drop it silently; the check on save names it
      const known = f.choices.some(c => c.value === value);
      control = html`<select class="r-input" id="${id}" name="${name}"${aria}><option value="">${f.required ? '- Pilih -' : '(tidak ada)'}</option>${f.choices.map(c => html`<option value="${c.value}"${attrIf('selected', c.value === value)}>${c.label}</option>`)}${value && !known ? html`<option value="${value}" selected>${value} (tidak ada di halaman ini)</option>` : ''}</select>`;
   } else switch (f.kind) {
      case 'enum':
         control = html`<select class="r-input" id="${id}" name="${name}"${aria}><option value="">${f.required ? '- Pilih -' : '(bawaan)'}</option>${f.options!.map(o => html`<option value="${o}"${attrIf('selected', String(o) === value)}>${o}</option>`)}</select>`; break;
      case 'bool':
         control = html`<select class="r-input" id="${id}" name="${name}"${aria}><option value="">(bawaan)</option><option value="true"${attrIf('selected', value === 'true')}>ya</option><option value="false"${attrIf('selected', value === 'false')}>tidak</option></select>`; break;
      case 'int':
         control = html`<input class="r-input" id="${id}" name="${name}" inputmode="numeric" value="${value}"${aria}>`; break;
      case 'code': case 'yaml':
         control = html`<textarea class="r-input r-mono r-prop-code" id="${id}" name="${name}" rows="${Math.min(14, Math.max(f.kind === 'yaml' ? 2 : 3, value.split('\n').length + 1))}" spellcheck="false"${aria}>${value}</textarea>`; break;
      default:
         // a one-line input drops the line breaks of its value, so saving would join the lines (BUG-020)
         control = value.includes('\n')
            ? html`<textarea class="r-input" id="${id}" name="${name}" rows="${Math.min(14, value.split('\n').length + 1)}"${aria}>${value}</textarea>`
            : html`<input class="r-input" id="${id}" name="${name}" value="${value}"${aria}>`;
   }
   const wide = f.kind === 'code' || f.kind === 'yaml';
   return html`<div class="r-field ${wide ? 'r-col-12' : 'r-col-6'}">${label}${control}
      ${f.help || f.kind === 'yaml' ? html`<p class="r-help" id="${id}-help">${f.help ?? ''}${f.kind === 'yaml' ? ` ${f.help ? '' : 'Ditulis dalam YAML.'} Kosongkan untuk menghapus.` : ''}</p>` : ''}
      ${error ? html`<p class="r-error-text" id="${id}-err">${error}</p>` : ''}</div>`;
}

/** Processes and validations name a region by static id, and a detail grid names its master: offer the page's regions
 *  that fit (forms and grids for a process, grids for a validation or a master) instead of a text box to type into. */
function withRegionChoices(fields: Field[], kind: string, page: PageSpec, obj: Json): Field[] {
   const regions = ((page.regions ?? []) as unknown as Json[]).filter(r => typeof r.static_id === 'string');
   const grids = regions.filter(r => r.type === 'interactive_grid');
   const choice = (r: Json): Choice => ({ value: String(r.static_id), label: `${r.static_id} (${r.title ?? r.type}, ${r.type})` });
   const pick: Record<string, Json[] | undefined> = {
      process: regions.filter(r => r.type === 'form' || r.type === 'interactive_grid'),
      validation: grids,
   };
   return fields.map(f => {
      if (f.key === 'region' && pick[kind]) return { ...f, choices: pick[kind]!.map(choice) };
      if (f.key === 'master.region' && kind === 'region') return { ...f, choices: grids.filter(g => g.static_id !== obj.static_id).map(choice) };
      if (f.key === 'filtered_region' && kind === 'region') {
         return { ...f, choices: regions.filter(r => FACET_TARGETS.includes(String(r.type)) && r.static_id !== obj.static_id).map(choice) };
      }
      return f;
   });
}

// ---------------------------------------------------------------- components of a page

type Kind = 'page' | 'region' | 'item' | 'button' | 'column' | 'validation' | 'process' | 'branch' | 'computation' | 'da';
interface NodeAt { kind: Kind; list: Json[] | null; index: number; obj: Json; def: Schema; exclude: string[]; title: string }

const KIND_LABEL: Record<Kind, string> = {
   page: 'Halaman', region: 'Region', item: 'Item', button: 'Tombol', column: 'Kolom', validation: 'Validasi', process: 'Proses', branch: 'Branch', computation: 'Computation',
   da: 'Dynamic action',
};
const PAGE_LISTS = { validation: 'validations', process: 'processes', branch: 'branches', computation: 'computations', da: 'dynamic_actions' } as const;
const REGION_LISTS = { item: 'items', button: 'buttons', column: 'columns' } as const;

function nodeTitle(kind: Kind, o: Json): string {
   switch (kind) {
      case 'page': return `${o.page}. ${o.name}`;
      case 'region': return `${o.title ?? o.static_id}`;
      case 'item': case 'button': case 'validation': case 'process': case 'da': return String(o.name);
      case 'column': return String(o.name);
      case 'branch': return `ke halaman ${o.page}${o.when_button ? ` (${o.when_button})` : ''}`;
      case 'computation': return String(o.item);
   }
}

/** "page", "region:0", "item:0:2", "button:0:1", "column:0:3", "validation:1", "process:0", "branch:0", "computation:0" */
function locate(page: PageSpec, ref: string): NodeAt | null {
   const p = page as unknown as Json;
   const [kind, a, b] = ref.split(':') as [Kind, string?, string?];
   const n = (x?: string) => (x !== undefined && /^\d+$/.test(x) ? Number(x) : -1);
   const pick = (list: unknown, i: number, k: Kind, def: Schema, exclude: string[] = []): NodeAt | null => {
      const arr = list as Json[] | undefined;
      if (!arr || i < 0 || i >= arr.length) return null;
      return { kind: k, list: arr, index: i, obj: arr[i], def, exclude, title: nodeTitle(k, arr[i]) };
   };
   if (kind === 'page') return { kind, list: null, index: 0, obj: p, def: PAGE_DEF, exclude: ['regions', 'validations', 'processes', 'branches', 'computations', 'dynamic_actions'], title: nodeTitle('page', p) };
   if (kind === 'region') return pick(p.regions, n(a), kind, DEFS.region, ['items', 'buttons', 'columns']);
   if (kind in REGION_LISTS) {
      const region = (p.regions as Json[] | undefined)?.[n(a)];
      return region ? pick(region[REGION_LISTS[kind as keyof typeof REGION_LISTS]], n(b), kind, DEFS[kind]) : null;
   }
   if (kind === 'da') return pick(p.dynamic_actions, n(a), kind, DEFS.dynamicAction);
   if (kind in PAGE_LISTS) return pick(p[PAGE_LISTS[kind as keyof typeof PAGE_LISTS]], n(a), kind, DEFS[kind]);
   return null;
}

function treeHtml(page: PageSpec, base: string, selected: string, add: (action: string, label: string, extra?: Record<string, string>) => SafeHtml): SafeHtml {
   const link = (ref: string, kind: Kind, text: string, meta?: string) =>
      html`<a href="${base}?node=${ref}"${selected === ref ? raw(' aria-current="true"') : ''}><span class="r-tree__kind">${KIND_LABEL[kind]}</span> ${text}${meta ? html` <span class="r-muted">${meta}</span>` : ''}</a>`;
   const regions = (page.regions ?? []) as unknown as Json[];
   const group = (kind: keyof typeof PAGE_LISTS, heading: string, action: string) => {
      const list = ((page as unknown as Json)[PAGE_LISTS[kind]] ?? []) as Json[];
      return html`<li><span class="r-tree__group">${heading}</span>${add(action, `Tambah ${KIND_LABEL[kind].toLowerCase()}`)}
         ${list.length ? html`<ul>${list.map((x, i) => html`<li>${link(`${kind}:${i}`, kind, nodeTitle(kind, x), kind === 'validation' || kind === 'process' ? String(x.type)
            : kind === 'da' ? (DA_EVENTS.find(([e]) => e === x.event)?.[1] ?? String(x.event)).toLowerCase() : undefined)}</li>`)}</ul>` : ''}</li>`;
   };
   return html`<ul class="r-tree" role="list">
  <li>${link('page', 'page', nodeTitle('page', page as unknown as Json))}
    <ul>
      <li><span class="r-tree__group">Region</span>${add('add_region', 'Tambah region')}
        ${regions.length ? html`<ul>${regions.map((r, ri) => {
            const sub = (kind: keyof typeof REGION_LISTS) => ((r[REGION_LISTS[kind]] ?? []) as Json[]).map((x, i) =>
               html`<li>${link(`${kind}:${ri}:${i}`, kind, String(x.name), kind === 'item' ? String(x.type) : undefined)}</li>`);
            const items = sub('item'); const buttons = sub('button'); const columns = sub('column');
            return html`<li>${link(`region:${ri}`, 'region', String(r.title ?? r.static_id), String(r.type))}
              <ul>${items}${buttons}${columns}</ul>
              <div class="r-tree__adds">${r.type === 'interactive_grid' ? add('add_column', 'Kolom', { region: String(ri) }) : html`${add('add_item', 'Item', { region: String(ri) })}${add('add_button', 'Tombol', { region: String(ri) })}`}</div></li>`;
         })}</ul>` : ''}</li>
      ${group('validation', 'Validasi', 'add_validation')}
      ${group('process', 'Proses', 'add_process')}
      ${group('branch', 'Branch', 'add_branch')}
      ${group('computation', 'Computation', 'add_computation')}
      ${group('da', 'Dynamic action', 'add_da')}
    </ul></li>
</ul>`;
}

// ---------------------------------------------------------------- new components

function uniqueName(existing: string[], base: string): string {
   let n = 1;
   while (existing.includes(`${base}${n}`)) n++;
   return `${base}${n}`;
}

function addComponent(page: PageSpec, action: string, regionIndex: number): string | null {
   const p = page as unknown as Json;
   const regions = (p.regions ??= []) as Json[];
   const allItems = regions.flatMap(r => ((r.items ?? []) as Json[]).map(i => String(i.name)));
   switch (action) {
      case 'add_region': {
         const sid = uniqueName(regions.map(r => String(r.static_id)), 'region_');
         regions.push({ static_id: sid, title: 'Region baru', type: 'static', source: { html: '<p>Isi region.</p>' } });
         return `region:${regions.length - 1}`;
      }
      case 'add_item': {
         const r = regions[regionIndex];
         if (!r) return null;
         const items = (r.items ??= []) as Json[];
         items.push({ name: uniqueName(allItems, `P${page.page}_ITEM_`), type: 'text', label: 'Item baru' });
         return `item:${regionIndex}:${items.length - 1}`;
      }
      case 'add_button': {
         const r = regions[regionIndex];
         if (!r) return null;
         const buttons = (r.buttons ??= []) as Json[];
         buttons.push({ name: uniqueName(regions.flatMap(x => ((x.buttons ?? []) as Json[]).map(b => String(b.name))), 'TOMBOL_'), label: 'Tombol baru' });
         return `button:${regionIndex}:${buttons.length - 1}`;
      }
      case 'add_validation': {
         const list = (p.validations ??= []) as Json[];
         list.push({ name: uniqueName(list.map(v => String(v.name)), 'validasi_'), type: 'sql_expression', expression: 'true', error_msg: 'Periksa isian.' });
         return `validation:${list.length - 1}`;
      }
      case 'add_process': {
         const list = (p.processes ??= []) as Json[];
         list.push({ name: uniqueName(list.map(v => String(v.name)), 'proses_'), type: 'plpgsql', code: 'null;' });
         return `process:${list.length - 1}`;
      }
      case 'add_branch': {
         const list = (p.branches ??= []) as Json[];
         list.push({ page: page.page });
         return `branch:${list.length - 1}`;
      }
      case 'add_da': {
         // a valid start: show the first region when the page loads; the developer changes it from there
         const first = regions[0];
         if (!first) return null;
         const list = (p.dynamic_actions ??= []) as Json[];
         list.push({ name: uniqueName(list.map(v => String(v.name)), 'da_'), event: 'page_load', actions: [{ action: 'show', regions: [first.static_id] }] });
         return `da:${list.length - 1}`;
      }
      case 'add_computation': {
         if (!allItems.length) return null;
         const list = (p.computations ??= []) as Json[];
         list.push({ item: allItems[0], type: 'static', expression: '' });
         return `computation:${list.length - 1}`;
      }
   }
   return null;
}

// ---------------------------------------------------------------- views

interface EditorState {
   values: Record<string, string>; errors: Record<string, string>; problems: string[]; conflict?: boolean;
   /** dynamic action node: the form as typed, and the YAML box */
   da?: { draft: DaDraft; yaml: string; focus?: string };
}
const daState = (da: Json): EditorState => ({ values: {}, errors: {}, problems: [], da: { draft: draftFromDa(da as unknown as DynamicActionSpec), yaml: daYaml(da as unknown as DynamicActionSpec) } });

function summaryHtml(st: EditorState): SafeHtml {
   if (st.conflict) return alert('warning', 'Aplikasi sudah diubah di tab lain atau oleh developer lain', html`<p>Perubahan Anda belum disimpan; isian Anda masih ada di formulir. Simpan lagi untuk menimpa versi terbaru dengan isian ini, atau muat ulang halaman untuk melihat versi terbaru dulu.</p>`, raw(' tabindex="-1" data-error-summary'));
   const all = [...Object.values(st.errors), ...st.problems];
   if (!all.length) return html``;
   return alert('danger', st.problems.length ? 'Perubahan tidak dapat disimpan' : all.length === 1 ? all[0] : 'Periksa isian berikut',
      st.problems.length || all.length > 1 ? html`<ul class="r-problems">${all.map(p => html`<li>${p}</li>`)}</ul>${st.problems.length ? specTermsHtml() : ''}` : undefined, raw(' tabindex="-1" data-error-summary'));
}

interface DesignerData {
   app: { alias: string; name: string }; page: PageSpec; pages: { page: number; name: string }[]; version: string; node: NodeAt; ref: string; homePage: number;
   /** functions the application's JavaScript registers (for execute_javascript) */
   js: string[];
   /** the page's lock, if any: locked by someone else = shown read-only (the save would be refused anyway) */
   lock: PageLock | null;
}

export function designerView(dev: DevSession, flash: Flash | null, d: DesignerData, st: EditorState, deleteError: string | null = null): SafeHtml {
   const base = `${appUrl(d.app.alias)}/pages/${d.page.page}`;
   const hidden = html`<input type="hidden" name="__csrf" value="${dev.csrf}"><input type="hidden" name="version" value="${d.version}">`;
   const locked = lockHeldByOther(d.lock, dev);
   const add = (action: string, label: string, extra: Record<string, string> = {}) => locked ? html`` : html`<form method="post" action="${base}" class="r-tree__add">${hidden}
      <input type="hidden" name="action" value="${action}">${Object.entries(extra).map(([k, v]) => html`<input type="hidden" name="${k}" value="${v}">`)}
      <button type="submit" class="r-btn r-btn--ghost r-btn--xs" aria-label="${label}${extra.region ? ` di region ${String(((d.page.regions ?? [])[Number(extra.region)] as { static_id?: string } | undefined)?.static_id ?? '')}` : ''}">${icon('plus')} ${label}</button></form>`;
   const fields = withRegionChoices(fieldsFor(d.node.def, d.node.exclude), d.node.kind, d.page, d.node.obj);
   const n = d.node;
   const canMove = n.list !== null;
   const moveForm = (action: string, label: string, disabled: boolean) => html`<form method="post" action="${base}">${hidden}
      <input type="hidden" name="action" value="${action}"><input type="hidden" name="node" value="${d.ref}">
      <button type="submit" class="r-btn r-btn--sm"${attrIf('disabled', disabled)}>${label}</button></form>`;
   const editor = html`<form class="r-region" method="post" action="${base}" novalidate aria-labelledby="editor-title">
  ${hidden}<input type="hidden" name="node" value="${d.ref}"><input type="hidden" name="action" value="${n.kind === 'da' ? 'da' : 'save'}">
  <div class="r-region__header"><h2 class="r-region__title" id="editor-title"><span class="r-badge">${KIND_LABEL[n.kind]}</span> ${n.title}</h2></div>
  <div class="r-region__body">${summaryHtml(st)}<fieldset class="r-fieldset-plain"${attrIf('disabled', locked)}><legend class="r-sr-only">${KIND_LABEL[n.kind]} ${n.title}</legend>
    ${n.kind === 'da' && st.da ? daFormHtml(d.page, st.da.draft, st.errors, st.da.yaml, st.da.focus, d.js)
      : html`<div class="r-form">${fields.map(f => fieldHtml(f, st.values[f.key] ?? '', st.errors[f.key]))}</div>`}</fieldset></div>
  <div class="r-region__footer"><button type="submit" class="r-btn r-btn--primary"${n.kind === 'da' ? raw(' name="do" value="save"') : ''}${attrIf('disabled', locked)}>${icon('save')} Simpan</button></div>
</form>`;
   const nodeActions = canMove && !locked ? html`<div class="r-node-actions" role="group" aria-label="Urutan dan hapus">
      ${moveForm('up', 'Naik', n.index === 0)}${moveForm('down', 'Turun', n.index === n.list!.length - 1)}
      <form method="post" action="${base}" data-confirm="Hapus ${KIND_LABEL[n.kind].toLowerCase()} ${n.title}?">${hidden}
        <input type="hidden" name="action" value="delete"><input type="hidden" name="node" value="${d.ref}">
        <button type="submit" class="r-btn r-btn--sm r-btn--danger">${icon('trash-2')} Hapus ${KIND_LABEL[n.kind].toLowerCase()}</button></form></div>` : html``;
   const deletePage = n.kind === 'page' && !locked ? html`<form class="r-region r-region--danger" method="post" action="${base}/delete" novalidate aria-labelledby="delpage-title">
  <input type="hidden" name="__csrf" value="${dev.csrf}"><input type="hidden" name="version" value="${d.version}">
  <div class="r-region__header"><h2 class="r-region__title" id="delpage-title">Hapus halaman</h2></div>
  <div class="r-region__body">
    ${deleteError ? alert('danger', deleteError, undefined, raw(' tabindex="-1" data-error-summary')) : ''}
    ${d.page.page === d.homePage ? html`<p>Halaman ini adalah beranda aplikasi. Ganti halaman beranda di properti aplikasi sebelum menghapusnya.</p>`
      : html`<p>Halaman beserta region, item, dan prosesnya dihapus. Link, branch, dan menu yang menuju halaman ini harus dihapus dulu; kalau masih ada, penghapusan ditolak dengan daftar letaknya.</p>
    <div class="r-form"><div class="r-field r-col-6"><label class="r-label" for="confirm-page">Ketik nomor halaman <span class="r-mono">${d.page.page}</span> untuk mengonfirmasi</label>
      <input class="r-input r-mono" id="confirm-page" name="confirm" inputmode="numeric" autocomplete="off" required${deleteError ? raw(' aria-invalid="true"') : ''}></div></div>`}
  </div>
  ${d.page.page === d.homePage ? '' : html`<div class="r-region__footer"><button type="submit" class="r-btn r-btn--danger">${icon('trash-2')} Hapus halaman</button></div>`}
</form>` : html``;
   const pagePicker = html`<form class="r-page-picker" method="get" action="${appUrl(d.app.alias)}/pages/go">
      <label class="r-label" for="go-page">Halaman</label>
      <select class="r-input" id="go-page" name="page" data-autosubmit>${d.pages.map(p => html`<option value="${p.page}"${attrIf('selected', p.page === d.page.page)}>${p.page}. ${p.name}</option>`)}</select>
      <button type="submit" class="r-btn r-btn--sm" data-autosubmit-fallback>Buka</button></form>`;
   const body = html`<div class="r-designer">
  <nav class="r-region r-designer__tree" aria-label="Struktur halaman">
    <div class="r-region__header">${pagePicker}</div>
    <div class="r-region__body">${treeHtml(d.page, base, d.ref, add)}</div>
  </nav>
  <div class="r-designer__main r-builder-stack">${pageToolsHtml(dev, base, d.lock, 'designer')}${nodeActions}${editor}${deletePage}</div>
</div>`;
   const actions = html`<a class="r-btn" href="${appUrl(d.app.alias)}/pages/new">${icon('plus')} Tambah halaman</a>
      <a class="r-btn r-btn--primary" href="${runUrl(dev.workspace, d.app.alias)}/${d.page.page}" target="_blank" rel="noopener">${icon('chevron-right')} Jalankan halaman</a>`;
   return shell({ dev, section: 'apps', title: `Halaman ${d.page.page}: ${d.page.name}`, flash, body, actions,
      crumbs: [{ label: 'Aplikasi', href: '/builder/apps' }, { label: d.app.name, href: appUrl(d.app.alias) }] });
}

/** spec keys the properties form leaves alone: the alias, and what has its own page in the builder */
const APP_OWN_PAGES = ['app', 'pages', 'theme', 'javascript'];

function appPropsView(dev: DevSession, flash: Flash | null, app: { alias: string; name: string }, version: string, st: EditorState): SafeHtml {
   const fields = fieldsFor(ROOT, APP_OWN_PAGES);
   const body = html`<form class="r-region" method="post" action="${appUrl(app.alias)}/properties" novalidate aria-labelledby="props-title">
  <input type="hidden" name="__csrf" value="${dev.csrf}"><input type="hidden" name="version" value="${version}">
  <div class="r-region__header"><h2 class="r-region__title" id="props-title">Properti aplikasi</h2></div>
  <div class="r-region__body">${summaryHtml(st)}
    <p class="r-help">Alias (<span class="r-mono">${app.alias}</span>) tidak bisa diubah di sini karena menjadi alamat aplikasi; ekspor lalu impor dengan alias baru bila perlu.</p>
    <div class="r-form">${fields.map(f => fieldHtml(f, st.values[f.key] ?? '', st.errors[f.key]))}</div></div>
  <div class="r-region__footer"><button type="submit" class="r-btn r-btn--primary">${icon('save')} Simpan</button></div>
</form>`;
   return shell({ dev, section: 'apps', title: 'Properti aplikasi', flash, body,
      crumbs: [{ label: 'Aplikasi', href: '/builder/apps' }, { label: app.name, href: appUrl(app.alias) }] });
}

// ---------------------------------------------------------------- routes

export interface DesignerContext extends BuilderContext {
   importText: (s: DevSession, text: string, expect?: { alias: string; hash: string | null }) => Promise<{ pages: number }>;
   importedBy: (s: DevSession) => string;
   findApp: (s: DevSession, alias: string) => Promise<{ id: string; alias: string; name: string; homePage: number }>;
}

export function registerDesigner(app: FastifyInstance, ctx: DesignerContext): void {
   const { pool, send } = ctx;

   async function load(s: DevSession, alias: string) {
      const a = await ctx.findApp(s, alias);
      const v = await pool.query('select spec_hash from rpx.applications where id = $1', [a.id]);
      const spec = await exportSpec(pool, s.workspace, a.alias);
      return { a, spec, version: String(v.rows[0].spec_hash) };
   }
   function pageOf(spec: AppSpec, no: string): PageSpec {
      const p = /^\d+$/.test(no) ? spec.pages.find(x => x.page === Number(no)) : undefined;
      if (!p) throw new HttpError(404, 'Halaman tidak ditemukan', `Aplikasi ini tidak punya halaman ${no}.`);
      return p;
   }
   const params = (req: FastifyRequest) => req.params as { alias: string; page: string };
   const pagesList = (spec: AppSpec) => spec.pages.map(p => ({ page: p.page, name: p.name })).sort((x, y) => x.page - y.page);

   /** Save the changed spec. Problems from the import come back; a newer version saved meanwhile throws StaleVersion. */
   async function save(s: DevSession, spec: AppSpec, alias: string, version: string): Promise<string[] | null> {
      try {
         await ctx.importText(s, specToYaml(spec, { workspace: s.workspace, exportedBy: ctx.importedBy(s) }), { alias, hash: version });
         return null;
      } catch (e) {
         if (e instanceof SpecError) return e.problems;
         throw e;
      }
   }

   app.get('/builder/apps/:alias/pages/go', async (req, reply) => {
      const s = await ctx.dev(req, reply);
      if (!s) return reply;
      const no = String((req.query as Record<string, unknown>).page ?? '');
      return reply.redirect(`${appUrl(params(req).alias)}/pages/${/^\d+$/.test(no) ? no : ''}`, 303);
   });

   app.get('/builder/apps/:alias/pages/:page', async (req, reply) => {
      const s = await ctx.dev(req, reply);
      if (!s) return reply;
      const { a, spec, version } = await load(s, params(req).alias);
      const page = pageOf(spec, params(req).page);
      const lock = await lockOf(pool, a.id, page.page);
      const asked = String((req.query as Record<string, unknown>).node ?? 'page');
      const found = locate(page, asked);
      const ref = found ? asked : 'page';
      const node = found ?? locate(page, 'page')!;
      const fields = fieldsFor(node.def, node.exclude);
      return send(reply, designerView(s, await takeFlash(pool, s),
         { app: a, page, pages: pagesList(spec), version, node, ref, homePage: spec.home_page ?? 1, js: jsFunctions(spec.javascript), lock },
         node.kind === 'da' ? daState(node.obj) : { values: valuesOf(node.obj, fields), errors: {}, problems: [] }));
   });

   app.post('/builder/apps/:alias/pages/:page', async (req, reply) => {
      const s = await ctx.dev(req, reply);
      if (!s) return reply;
      const { a, spec, version } = await load(s, params(req).alias);
      const page = pageOf(spec, params(req).page);
      const lock = await lockOf(pool, a.id, page.page);
      const b = req.body as Record<string, string>;
      const base = `${appUrl(a.alias)}/pages/${page.page}`;
      const ref = String(b.node ?? 'page');
      const render = (node: NodeAt, st: EditorState, status: number) =>
         send(reply, designerView(s, null, { app: a, page, pages: pagesList(spec), version, node, ref, homePage: spec.home_page ?? 1, js: jsFunctions(spec.javascript), lock }, st), status);

      // someone else saved first: show the newest version, keep what this developer typed
      const conflict = async () => {
         const fresh = await load(s, a.alias);
         const p2 = pageOf(fresh.spec, String(page.page));
         const node = locate(p2, ref) ?? locate(p2, 'page')!;
         const fields = fieldsFor(node.def, node.exclude);
         const values = b.action === 'save' ? Object.fromEntries(fields.map(f => [f.key, String(b[`f.${f.key}`] ?? '')])) : valuesOf(node.obj, fields);
         const st: EditorState = node.kind === 'da'
            ? { ...daState(node.obj), ...(b.action === 'da' ? { da: { draft: draftFromBody(b), yaml: String(b.yaml ?? '') } } : {}) }
            : { values, errors: {}, problems: [] };
         return send(reply, designerView(s, null, { app: a, page: p2, pages: pagesList(fresh.spec), version: fresh.version, node, ref, homePage: fresh.spec.home_page ?? 1, js: jsFunctions(fresh.spec.javascript), lock },
            { ...st, conflict: true }), 409);
      };
      if (b.version !== version) return conflict();
      const apply = async () => {
         const action = String(b.action ?? '');
         if (action === 'add_column') {
            // interactive grid: the next column of its table, edited the way its type suggests
            const ri = Number(b.region ?? -1);
            const region = (page.regions ?? [])[ri] as unknown as Json | undefined;
            const table = region?.type === 'interactive_grid' ? String((region.source as Json | undefined)?.table ?? '') : '';
            if (!region || !table) throw new HttpError(400, 'Tidak bisa ditambahkan', 'Kolom hanya bisa ditambahkan ke interactive grid yang membaca tabel.');
            const [schemaName, tableName] = table.includes('.') ? table.split('.', 2) : [spec.parsing_schema, table];
            const role = (await pool.query('select db_role from rpx.workspaces where id = $1', [s.workspaceId])).rows[0].db_role as string;
            const t = (await listTables(pool, schemaName, role)).find(x => x.name === tableName);
            if (!t) throw new HttpError(400, 'Tidak bisa ditambahkan', `Tabel ${table} tidak ditemukan atau tidak bisa dibaca role workspace.`);
            const lovs = ((spec as unknown as Json).lovs ??= {}) as Record<string, unknown>;
            const columns = (region.columns ??= []) as Json[];
            const col = nextGridColumn(t, columns.map(c => String(c.name)), lovs);
            if (!Object.keys(lovs).length) delete (spec as unknown as Json).lovs;
            if (!col) {
               await setFlash(pool, s, { kind: 'info', text: `Semua kolom tabel ${tableName} sudah ada di grid ini.` });
               return reply.redirect(`${base}?node=region:${ri}`, 303);
            }
            columns.push(col as Json);
            const problems = await save(s, spec, a.alias, version);
            if (problems) {
               const node = locate(page, 'page')!;
               return render(node, { values: valuesOf(node.obj, fieldsFor(node.def, node.exclude)), errors: {}, problems }, 422);
            }
            await setFlash(pool, s, { kind: 'success', text: `Kolom ${String(col.name)} ditambahkan. Ubah propertinya lalu simpan.` });
            return reply.redirect(`${base}?node=column:${ri}:${columns.length - 1}`, 303);
         }
         if (action.startsWith('add_')) {
            const created = addComponent(page, action, Number(b.region ?? -1));
            if (!created) throw new HttpError(400, 'Tidak bisa ditambahkan', action === 'add_computation' ? 'Computation membutuhkan item; tambahkan item dulu.'
               : action === 'add_da' ? 'Dynamic action membutuhkan region di halaman; tambahkan region dulu.' : 'Region tujuan tidak ada.');
            const problems = await save(s, spec, a.alias, version);
            if (problems) {
               const node = locate(page, 'page')!;
               return render(node, { values: valuesOf(node.obj, fieldsFor(node.def, node.exclude)), errors: {}, problems }, 422);
            }
            const node = locate(page, created)!;
            await setFlash(pool, s, { kind: 'success', text: `${KIND_LABEL[node.kind]} ${node.title} ditambahkan. Ubah propertinya lalu simpan.` });
            return reply.redirect(`${base}?node=${created}`, 303);
         }

         const node = locate(page, ref);
         if (!node) throw new HttpError(404, 'Komponen tidak ditemukan', 'Komponen ini sudah tidak ada di halaman. Muat ulang Page Designer.');
         const fields = fieldsFor(node.def, node.exclude);

         if (action === 'up' || action === 'down') {
            const to = node.index + (action === 'up' ? -1 : 1);
            if (!node.list || to < 0 || to >= node.list.length) return reply.redirect(`${base}?node=${ref}`, 303);
            [node.list[node.index], node.list[to]] = [node.list[to], node.list[node.index]];
            const problems = await save(s, spec, a.alias, version);
            if (problems) return render(node, { ...(node.kind === 'da' ? daState(node.obj) : { values: valuesOf(node.obj, fields), errors: {} }), problems }, 422);
            const moved = ref.replace(/(\d+)$/, String(to));
            return reply.redirect(`${base}?node=${moved}`, 303);
         }
         if (action === 'delete') {
            if (!node.list) throw new HttpError(400, 'Tidak bisa dihapus', 'Halaman dihapus lewat bagian "Hapus halaman".');
            node.list.splice(node.index, 1);
            const problems = await save(s, spec, a.alias, version);
            if (problems) {
               const fresh = await load(s, a.alias);
               const p2 = pageOf(fresh.spec, String(page.page));
               const back = locate(p2, ref)!;
               return send(reply, designerView(s, null, { app: a, page: p2, pages: pagesList(fresh.spec), version: fresh.version, node: back, ref, homePage: fresh.spec.home_page ?? 1, js: jsFunctions(fresh.spec.javascript), lock },
                  { ...(back.kind === 'da' ? daState(back.obj) : { values: valuesOf(back.obj, fields), errors: {} }), problems: [`${KIND_LABEL[node.kind]} ${node.title} tidak dihapus:`, ...problems] }), 422);
            }
            await setFlash(pool, s, { kind: 'success', text: `${KIND_LABEL[node.kind]} ${node.title} dihapus.` });
            return reply.redirect(base, 303);
         }
         if (action === 'da' && node.kind === 'da') {
            // the dynamic action form: row operations re-render, "save" and "save_yaml" store it
            const op = String(b.do ?? 'save');
            const draft = draftFromBody(b);
            const yamlText = String(b.yaml ?? '').replace(/\r\n/g, '\n');
            const again = (errors: Record<string, string>, problems: string[], status: number, focus?: string) =>
               render(node, { values: {}, errors, problems, da: { draft, yaml: yamlText, focus } }, status);
            let da: DynamicActionSpec;
            if (op === 'save_yaml') {
               let parsed: unknown;
               try { parsed = YAML.parse(yamlText); } catch (e) { return again({ yaml: `YAML tidak valid: ${(e as Error).message.split('\n')[0]}` }, [], 422); }
               if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return again({ yaml: 'Isi YAML harus satu dynamic action (name, event, actions, ...).' }, [], 422);
               da = parsed as DynamicActionSpec;
            } else if (op === 'save') {
               const r = draftToDa(draft);
               if (Object.keys(r.errors).length) return again(r.errors, [], 422);
               da = r.da;
            } else {
               if (!applyRowOp(draft, op)) throw new HttpError(400, 'Aksi tidak dikenal', 'Muat ulang Page Designer lalu coba lagi.');
               return again({}, [], 200, focusAfter(draft, op));
            }
            node.list![node.index] = da as unknown as Json;
            const problems = await save(s, spec, a.alias, version);
            if (problems) {
               return op === 'save_yaml' ? again({ yaml: 'Lihat daftar masalah di atas.' }, problems, 422) : again({}, problems, 422);
            }
            await setFlash(pool, s, { kind: 'success', text: `Dynamic action ${da.name} disimpan.` });
            return reply.redirect(`${base}?node=${ref}`, 303);
         }
         if (action !== 'save') throw new HttpError(400, 'Aksi tidak dikenal', 'Muat ulang Page Designer lalu coba lagi.');

         const values = Object.fromEntries(fields.map(f => [f.key, String(b[`f.${f.key}`] ?? '')]));
         const { obj, errors } = applyValues(node.obj, fields, values);
         if (Object.keys(errors).length) return render(node, { values, errors, problems: [] }, 422);
         if (node.kind === 'page' && obj.page !== page.page) {
            return render(node, { values, errors: { page: 'Nomor halaman tidak bisa diubah di sini; buat halaman baru lalu hapus yang lama.' }, problems: [] }, 422);
         }
         if (node.list) node.list[node.index] = obj;
         else { for (const k of Object.keys(page)) delete (page as unknown as Json)[k]; Object.assign(page, obj); }
         const problems = await save(s, spec, a.alias, version);
         if (problems) return render(node, { values, errors: {}, problems }, 422);
         await setFlash(pool, s, { kind: 'success', text: `${KIND_LABEL[node.kind]} ${nodeTitle(node.kind, obj)} disimpan.` });
         return reply.redirect(`${base}?node=${ref}`, 303);
      };
      try {
         return await apply();
      } catch (e) {
         if (e instanceof StaleVersion) return conflict();
         throw e;
      }
   });

   app.post('/builder/apps/:alias/pages/:page/delete', async (req, reply) => {
      const s = await ctx.dev(req, reply);
      if (!s) return reply;
      const { a, spec, version } = await load(s, params(req).alias);
      const page = pageOf(spec, params(req).page);
      const lock = await lockOf(pool, a.id, page.page);
      const b = req.body as Record<string, string>;
      const node = locate(page, 'page')!;
      const again = (msg: string, status: number) => send(reply, designerView(s, null,
         { app: a, page, pages: pagesList(spec), version, node, ref: 'page', homePage: spec.home_page ?? 1, js: jsFunctions(spec.javascript), lock },
         { values: valuesOf(node.obj, fieldsFor(node.def, node.exclude)), errors: {}, problems: [] }, msg), status);
      if (b.version !== version) return again('Aplikasi sudah diubah developer lain. Muat ulang lalu ulangi.', 409);
      if (String(b.confirm ?? '').trim() !== String(page.page)) return again('Ketik nomor halaman untuk mengonfirmasi. Halaman tidak dihapus.', 422);
      if (page.page === (spec.home_page ?? 1)) return again('Halaman beranda tidak bisa dihapus.', 422);
      spec.pages = spec.pages.filter(p => p !== page);
      let problems: string[] | null;
      try {
         problems = await save(s, spec, a.alias, version);
      } catch (e) {
         if (e instanceof StaleVersion) return again('Aplikasi sudah diubah developer lain. Muat ulang lalu ulangi.', 409);
         throw e;
      }
      if (problems) return again(`Halaman tidak dihapus karena masih dirujuk: ${problems.join(' ')}`, 422);
      await setFlash(pool, s, { kind: 'success', text: `Halaman ${page.page} (${page.name}) dihapus.` });
      return reply.redirect(appUrl(a.alias), 303);
   });

   // ---------- S13 application properties ----------
   const propFields = () => fieldsFor(ROOT, APP_OWN_PAGES);

   app.get('/builder/apps/:alias/properties', async (req, reply) => {
      const s = await ctx.dev(req, reply);
      if (!s) return reply;
      const { a, spec, version } = await load(s, params(req).alias);
      return send(reply, appPropsView(s, await takeFlash(pool, s), a, version, { values: valuesOf(spec as unknown as Json, propFields()), errors: {}, problems: [] }));
   });

   app.post('/builder/apps/:alias/properties', async (req, reply: FastifyReply) => {
      const s = await ctx.dev(req, reply);
      if (!s) return reply;
      const { a, spec, version } = await load(s, params(req).alias);
      const b = req.body as Record<string, string>;
      const fields = propFields();
      const values = Object.fromEntries(fields.map(f => [f.key, String(b[`f.${f.key}`] ?? '')]));
      if (b.version !== version) return send(reply, appPropsView(s, null, a, version, { values, errors: {}, problems: [], conflict: true }), 409);
      const { obj, errors } = applyValues(spec as unknown as Json, fields, values);
      if (Object.keys(errors).length) return send(reply, appPropsView(s, null, a, version, { values, errors, problems: [] }), 422);
      let problems: string[] | null;
      try {
         problems = await save(s, obj as unknown as AppSpec, a.alias, version);
      } catch (e) {
         if (e instanceof StaleVersion) {
            const fresh = await load(s, a.alias);
            return send(reply, appPropsView(s, null, a, fresh.version, { values, errors: {}, problems: [], conflict: true }), 409);
         }
         throw e;
      }
      if (problems) return send(reply, appPropsView(s, null, a, version, { values, errors: {}, problems }), 422);
      await setFlash(pool, s, { kind: 'success', text: 'Properti aplikasi disimpan.' });
      return reply.redirect(`${appUrl(a.alias)}/properties`, 303);
   });
}
