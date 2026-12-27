import YAML from 'yaml';
import { specYamlBody } from '../spec/export.ts';

// Diff antar versi spec: a line diff of two spec texts (Myers, written here) plus a summary of what changed per page and
// component, read from the parsed documents.
//
// - "Dirapikan" (the default) compares both texts after parsing and writing them again the way Ekspor writes them, so
//   comments, the export header (its time stamp differs on every save), quoting and key order of a hand-written file do
//   not show up as changes. A text that does not parse is compared as it is.
// - The summary is generic: lists of objects with an id field (page, static_id, name, item, column) and maps of objects
//   (lovs, authorization) are collections whose members are added, removed or changed; everything else is a property.

export type OpKind = ' ' | '-' | '+';
/** one line of the diff; a/b are 1-based line numbers in the old/new text (absent on the side the line is not in) */
export interface Op { t: OpKind; a?: number; b?: number; text: string }

/** Line diff, shortest edit script (Myers). Beyond maxD edits the middle is reported as all removed then all added. */
export function diffLines(a: string[], b: string[], maxD = 6000): Op[] {
   let pre = 0;
   while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++;
   let suf = 0;
   while (suf < a.length - pre && suf < b.length - pre && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf++;
   const A = a.slice(pre, a.length - suf), B = b.slice(pre, b.length - suf);
   const mid = myers(A, B, maxD) ?? [...A.map(text => ({ t: '-' as const, text })), ...B.map(text => ({ t: '+' as const, text }))];
   const ops: { t: OpKind; text: string }[] = [
      ...a.slice(0, pre).map(text => ({ t: ' ' as const, text })),
      ...mid,
      ...a.slice(a.length - suf).map(text => ({ t: ' ' as const, text })),
   ];
   let x = 0, y = 0;
   return ops.map(o => {
      if (o.t === ' ') return { t: o.t, a: ++x, b: ++y, text: o.text };
      if (o.t === '-') return { t: o.t, a: ++x, text: o.text };
      return { t: o.t, b: ++y, text: o.text };
   });
}

function myers(A: string[], B: string[], maxD: number): { t: OpKind; text: string }[] | null {
   const n = A.length, m = B.length;
   if (!n) return B.map(text => ({ t: '+' as const, text }));
   if (!m) return A.map(text => ({ t: '-' as const, text }));
   const off = n + m + 1;
   const v = new Int32Array(2 * off + 1);
   const trace: Int32Array[] = []; // trace[d] = v[-d..d] as it was before step d
   for (let d = 0; d <= Math.min(n + m, maxD); d++) {
      trace.push(v.slice(off - d, off + d + 1));
      for (let k = -d; k <= d; k += 2) {
         let x = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? v[off + k + 1] : v[off + k - 1] + 1;
         let y = x - k;
         while (x < n && y < m && A[x] === B[y]) { x++; y++; }
         v[off + k] = x;
         if (x >= n && y >= m) return backtrack(A, B, trace, d);
      }
   }
   return null;
}

function backtrack(A: string[], B: string[], trace: Int32Array[], dEnd: number): { t: OpKind; text: string }[] {
   const out: { t: OpKind; text: string }[] = [];
   let x = A.length, y = B.length;
   for (let d = dEnd; d > 0; d--) {
      const vp = trace[d], at = (k: number) => vp[k + d];
      const k = x - y;
      const prevK = k === -d || (k !== d && at(k - 1) < at(k + 1)) ? k + 1 : k - 1;
      const prevX = at(prevK), prevY = prevX - prevK;
      while (x > prevX && y > prevY) out.push({ t: ' ', text: A[--x] }), y--;
      if (x === prevX) out.push({ t: '+', text: B[--y] });
      else out.push({ t: '-', text: A[--x] });
   }
   while (x > 0 && y > 0) out.push({ t: ' ', text: A[--x] }), y--;
   return out.reverse();
}

export interface Hunk { aStart: number; aLen: number; bStart: number; bLen: number; ops: Op[] }

/** Changed lines with `context` unchanged lines around them; context = Infinity keeps everything in one hunk. */
export function hunks(ops: Op[], context = 3): Hunk[] {
   const changed = ops.map((o, i) => (o.t === ' ' ? -1 : i)).filter(i => i >= 0);
   if (!changed.length) return [];
   const out: Hunk[] = [];
   let start = Math.max(0, changed[0] - context), end = Math.min(ops.length, changed[0] + context + 1);
   const flush = () => {
      const part = ops.slice(start, end);
      const firstA = part.find(o => o.a !== undefined)?.a, firstB = part.find(o => o.b !== undefined)?.b;
      const aLen = part.filter(o => o.t !== '+').length, bLen = part.filter(o => o.t !== '-').length;
      // unified diff convention: an empty side starts at the line before
      const aStart = firstA ?? lineBefore(ops, start, 'a'), bStart = firstB ?? lineBefore(ops, start, 'b');
      out.push({ aStart, aLen, bStart, bLen, ops: part });
   };
   for (const i of changed.slice(1)) {
      if (i - context <= end) end = Math.min(ops.length, i + context + 1);
      else { flush(); start = Math.max(0, i - context); end = Math.min(ops.length, i + context + 1); }
   }
   flush();
   return out;
}

function lineBefore(ops: Op[], i: number, side: 'a' | 'b'): number {
   for (let j = i - 1; j >= 0; j--) if (ops[j][side] !== undefined) return ops[j][side]!;
   return 0;
}

/** The diff as unified diff text (git apply / patch can read it). */
export function unifiedText(hs: Hunk[], from: string, to: string): string {
   if (!hs.length) return '';
   const range = (start: number, len: number) => (len === 1 ? `${start}` : `${start},${len}`);
   return [`--- ${from}`, `+++ ${to}`, ...hs.flatMap(h => [
      `@@ -${range(h.aStart, h.aLen)} +${range(h.bStart, h.bLen)} @@`,
      ...h.ops.map(o => `${o.t}${o.text}`),
   ])].join('\n') + '\n';
}

/** A stored spec text tidied for comparison, and its parsed document (null when it does not parse as a map). */
export function tidy(text: string): { text: string; doc: Record<string, unknown> | null } {
   let doc: unknown;
   try { doc = YAML.parse(text); } catch { return { text, doc: null }; }
   if (!isMap(doc)) return { text, doc: null };
   return { text: specYamlBody(doc), doc };
}

export const splitLines = (text: string): string[] => {
   const lines = text.replace(/\r\n?/g, '\n').split('\n');
   if (lines.length && lines[lines.length - 1] === '') lines.pop();
   return lines;
};

// ---------- summary ----------

export interface Change {
   kind: 'add' | 'remove' | 'change';
   /** where: "Halaman 2 · Form karyawan" › "Region form" › "Item P2_GAJI" */
   path: string[];
   /** for 'change': the properties whose value differs (not the members listed as their own changes) */
   props: string[];
}

const KEY_LABEL: Record<string, string> = {
   pages: 'Halaman', regions: 'Region', items: 'Item', buttons: 'Tombol', columns: 'Kolom', processes: 'Proses',
   validations: 'Validasi', branches: 'Branch', computations: 'Computation', dynamic_actions: 'Dynamic action',
   actions: 'Aksi', lovs: 'LOV', authorization: 'Otorisasi', application_items: 'Item aplikasi', facets: 'Facet',
   entries: 'Entri', navigation: 'Menu', translations: 'Terjemahan', text_messages: 'Pesan teks', series: 'Seri',
};
const ID_FIELDS = ['page', 'static_id', 'name', 'item', 'column', 'label'];

function isMap(x: unknown): x is Record<string, unknown> {
   return typeof x === 'object' && x !== null && !Array.isArray(x);
}

/** stable JSON (keys sorted) so that key order does not count as a change */
function stable(x: unknown): string {
   if (Array.isArray(x)) return `[${x.map(stable).join(',')}]`;
   if (isMap(x)) return `{${Object.keys(x).sort().map(k => `${JSON.stringify(k)}:${stable(x[k])}`).join(',')}}`;
   return JSON.stringify(x) ?? 'null';
}

type Members = { order: string[]; byId: Map<string, Record<string, unknown>> };

/** the members of a collection (a list of objects with a unique id field, or a map of objects), or null */
function members(v: unknown, field: string | null): Members | null {
   if (Array.isArray(v)) {
      if (!field || !v.every(isMap)) return null;
      const byId = new Map<string, Record<string, unknown>>();
      for (const e of v as Record<string, unknown>[]) {
         const id = e[field];
         if (id === undefined || id === null || typeof id === 'object' || byId.has(String(id))) return null;
         byId.set(String(id), e);
      }
      return { order: [...byId.keys()], byId };
   }
   if (isMap(v)) {
      const vals = Object.values(v);
      if (!vals.length || !vals.every(isMap)) return null;
      return { order: Object.keys(v), byId: new Map(Object.entries(v) as [string, Record<string, unknown>][]) };
   }
   return null;
}

/** the id field shared by both sides' lists, or null (for maps the key is the id) */
function idField(a: unknown, b: unknown): string | null {
   const all = [...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])];
   if (!all.length || !all.every(isMap)) return null;
   return ID_FIELDS.find(f => all.every(e => (e as Record<string, unknown>)[f] !== undefined)) ?? null;
}

function memberLabel(key: string, id: string, e: Record<string, unknown> | undefined): string {
   const what = KEY_LABEL[key] ?? key;
   if (key === 'pages') {
      const name = e?.title ?? e?.name;
      return typeof name === 'string' && name ? `${what} ${id} · ${name}` : `${what} ${id}`;
   }
   return `${what} ${id}`;
}

function compareEntity(path: string[], a: Record<string, unknown>, b: Record<string, unknown>, out: Change[]): void {
   const props: string[] = [];
   const nested: Change[] = [];
   const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])];
   for (const key of keys) {
      const va = a[key], vb = b[key];
      if (stable(va) === stable(vb)) continue;
      const field = idField(va, vb);
      const ma = va === undefined ? emptyLike(vb, field) : members(va, field);
      const mb = vb === undefined ? emptyLike(va, field) : members(vb, field);
      if (!ma || !mb) { props.push(key); continue; }
      for (const id of mb.order) {
         if (!ma.byId.has(id)) nested.push({ kind: 'add', path: [...path, memberLabel(key, id, mb.byId.get(id))], props: [] });
      }
      for (const id of ma.order) {
         const ea = ma.byId.get(id)!, eb = mb.byId.get(id);
         if (!eb) nested.push({ kind: 'remove', path: [...path, memberLabel(key, id, ea)], props: [] });
         else if (stable(ea) !== stable(eb)) compareEntity([...path, memberLabel(key, id, eb)], ea, eb, nested);
      }
      const kept = ma.order.filter(id => mb.byId.has(id)), keptB = mb.order.filter(id => ma.byId.has(id));
      if (Array.isArray(va) && Array.isArray(vb) && kept.join('\u0000') !== keptB.join('\u0000')) props.push(`urutan ${key}`);
   }
   if (props.length) out.push({ kind: 'change', path, props });
   out.push(...nested);
}

/** a missing collection compares as an empty one of the same shape */
function emptyLike(other: unknown, field: string | null): Members | null {
   return members(other, field) ? { order: [], byId: new Map() } : null;
}

/** What changed between two parsed spec documents, page by page and component by component. */
export function summarize(a: Record<string, unknown>, b: Record<string, unknown>): Change[] {
   const out: Change[] = [];
   compareEntity(['Aplikasi'], a, b, out);
   // "Aplikasi" is implied for everything below it
   return out.map(c => (c.path.length > 1 ? { ...c, path: c.path.slice(1) } : c));
}
