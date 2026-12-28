import { AsyncLocalStorage } from 'node:async_hooks';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { EN } from './ui-text-en.ts';

// Built-in texts of the engine (buttons, report toolbar, pagination, built-in messages, the login and error pages, the
// texts the browser script shows). Each is written in Bahasa Indonesia in the code, wrapped in T('...'), and is also
// the key of its translation in the catalogs below: T('Cari') gives "Search" while the page is shown in English.
// Values are inserted with %0, %1, ...: T('Baris %0–%1', a, b). The same Indonesian word that needs two English ones
// gets a context after ||, which is never shown: T('Kolom||filter') is "Kolom" in Indonesian and "Column" in English.
//
// The language comes from the request: resolveApp sets it once the application and the user's language are known.
// Outside an application request (builder, CLI, tests) T returns the Indonesian text.
//
// A developer can reword a built-in text for one application, in a language other than the primary one, with an entry
// in its translations under the built-in text: translations.en: { "Atur ulang": "Clear" }.

interface UiStore { lang: string; own: Record<string, string>; theme?: string | null; script?: string | null }
const als = new AsyncLocalStorage<UiStore>();

const CATALOGS: Record<string, Record<string, string>> = { en: EN };

/** run the rest of a request with its own (still empty) language; the application sets it with setUiLang */
export function runWithUi(done: () => void): void {
   als.run({ lang: '', own: {} }, done);
}

/** the language of this request's built-in texts, and the application's own rewordings for it */
export function setUiLang(lang: string, own: Record<string, string> | undefined): void {
   const s = als.getStore();
   if (s) { s.lang = lang; s.own = own ?? {}; }
}

/** run fn with built-in texts in a language (tests, and code outside a request) */
export function withUiLang<R>(lang: string, fn: () => R, own: Record<string, string> = {}): R {
   return als.run({ lang, own }, fn);
}

/** the address of the application's theme stylesheet for this request (null: no theme) */
export function setUiTheme(href: string | null): void {
   const s = als.getStore();
   if (s) s.theme = href;
}
export function uiTheme(): string | null {
   return als.getStore()?.theme ?? null;
}
/** the address of the application's JavaScript file for this request (null: it has none) */
export function setUiScript(src: string | null): void {
   const s = als.getStore();
   if (s) s.script = src;
}
export function uiScript(): string | null {
   return als.getStore()?.script ?? null;
}

export function uiLang(): string {
   return als.getStore()?.lang ?? '';
}

function lookup(s: string): string {
   const st = als.getStore();
   const plain = () => { const i = s.indexOf('||'); return i < 0 ? s : s.slice(0, i); };
   if (!st?.lang) return plain();
   if (Object.hasOwn(st.own, s) && st.own[s]) return st.own[s];
   const cat = CATALOGS[st.lang] ?? CATALOGS[st.lang.slice(0, 2)];
   return cat && Object.hasOwn(cat, s) ? cat[s] : plain();
}

/** a built-in text in the language of this request; %0, %1, ... replaced by args */
export function T(s: string, ...args: unknown[]): string {
   const t = lookup(s);
   return args.length ? t.replace(/%(\d)/g, (m, n: string) => (Number(n) < args.length ? String(args[Number(n)]) : m)) : t;
}

// The browser script (rpx.js) wraps its texts the same way. The server reads which ones once, and puts their
// translations in each page (a JSON block the script reads) when the page is not in Indonesian.
const CLIENT_KEYS = clientKeys(readFileSync(join(import.meta.dirname, '../client/rpx.js'), 'utf8'));

/** the keys of every T('...') in a source text: single-quoted literals, also both sides of T(x ? 'a' : 'b') */
export function clientKeys(src: string): string[] {
   const keys = new Set<string>();
   const lit = "'((?:[^'\\\\]|\\\\.)*)'";
   const unq = (s: string) => s.replace(/\\(.)/g, '$1');
   for (const m of src.matchAll(new RegExp(`\\bT\\(\\s*${lit}`, 'g'))) keys.add(unq(m[1]));
   for (const m of src.matchAll(new RegExp(`\\bT\\([^'()]*\\?\\s*${lit}\\s*:\\s*${lit}`, 'g'))) { keys.add(unq(m[1])); keys.add(unq(m[2])); }
   return [...keys];
}

/** translations of the browser script's texts for this request, or null when they are not needed */
export function clientTexts(): Record<string, string> | null {
   if (!uiLang()) return null;
   const out: Record<string, string> = {};
   for (const k of CLIENT_KEYS) { const t = lookup(k); if (t !== k.split('||')[0]) out[k] = t; }
   return Object.keys(out).length ? out : null;
}

export const catalogs = CATALOGS;
