import type { AppDef, ItemDef, LovDef, NavDef, RegionDef } from './model.ts';

// Translations (Paket B): the developer writes the spec in the primary language and lists, per other language, the
// translation of each text (`translations.en: { "Karyawan": "Employees" }`). One entry translates that text wherever it
// appears. The engine builds one copy of the application per language, with every text a user reads (page names, titles,
// labels, help, buttons, menu, column headings, messages, ...) translated, so the rest of the engine needs no change.
// Named text messages (`text_messages`) are read in code with rpx_rt.msg('NAME') and in any text with &APP_TEXT$NAME.
// Never translated: SQL, code, names, values, and what comes from the database.

export interface I18n {
   primary: string;
   available: string[];
   translations: Record<string, Record<string, string>>;
   messages: Record<string, Record<string, string>>;
}

export const LANG_COOKIE = 'rpx_lang';
export const LANG_NAMES: Record<string, string> = { id: 'Bahasa Indonesia', en: 'English' };
export const langName = (code: string) => LANG_NAMES[code] ?? LANG_NAMES[code.slice(0, 2)] ?? code;

export function i18nOf(raw: Partial<I18n> | null | undefined): I18n {
   const primary = raw?.primary ?? 'id';
   return {
      primary, available: raw?.available?.length ? raw.available : [primary],
      translations: raw?.translations ?? {}, messages: raw?.messages ?? {},
   };
}

/**
 * The language for this request: the one the user chose (cookie), else the best of the browser's languages the
 * application offers, else the primary language.
 */
export function pickLang(i: I18n, cookie: string | undefined, acceptLanguage: string | undefined): string {
   if (cookie && i.available.includes(cookie)) return cookie;
   const wanted = (acceptLanguage ?? '').split(',').map((part, n) => {
      const [tag, ...params] = part.trim().split(';');
      const q = params.map(x => /^q=([\d.]+)$/.exec(x.trim())).find(Boolean);
      return { tag: tag.trim(), q: q ? Number(q[1]) : 1, n };
   }).filter(x => x.tag && x.q > 0).sort((a, b) => b.q - a.q || a.n - b.n);
   for (const w of wanted) {
      const exact = i.available.find(l => l.toLowerCase() === w.tag.toLowerCase());
      if (exact) return exact;
      const base = i.available.find(l => l.slice(0, 2) === w.tag.slice(0, 2).toLowerCase());
      if (base) return base;
   }
   return i.primary;
}

/** text of a message in a language (else the primary language, else the name) */
export function message(i: I18n, lang: string, name: string): string {
   const m = i.messages[name.toUpperCase()];
   return m?.[lang] ?? m?.[i.primary] ?? name;
}

const APP_TEXT = /&APP_TEXT\$([A-Za-z][A-Za-z0-9_]*)\./g;

/** A translator for one language: the translation of a whole text, then &APP_TEXT$NAME. replaced by the message. */
export function translator(i: I18n, lang: string): (s: string) => string {
   const map = lang === i.primary ? {} : i.translations[lang] ?? {};
   return (s: string) => {
      const t = Object.hasOwn(map, s) && map[s] ? map[s] : s;
      return t.includes('&APP_TEXT$') ? t.replace(APP_TEXT, (_, n: string) => message(i, lang, n)) : t;
   };
}

/**
 * Every text of the application a user reads, once each, in the order met (for the builder's translation page). Same
 * walk as the one that translates, so what is listed is exactly what can be translated.
 */
export function collectTexts(app: AppDef): string[] {
   const seen = new Set<string>();
   // nothing to translate in a text that is only #COLUMN# / &ITEM. placeholders and HTML tags (e.g. "#NAMA#")
   walk(structuredClone(app), s => { if (/\p{L}/u.test(s.replace(/<[^>]*>|#\w+#|&[\w$]+\.|&APP_TEXT\$\w+\./g, ''))) seen.add(s); return s; });
   return [...seen];
}

/** each text of the application with its translation into lang (null = not translated yet) */
export function translationStatus(app: AppDef, lang: string): { text: string; translation: string | null }[] {
   const map = app.i18n.translations[lang] ?? {};
   return collectTexts(app).map(text => ({ text, translation: Object.hasOwn(map, text) && map[text] ? map[text] : null }));
}

const cache = new Map<string, AppDef>();

/** The application in a language (cached per application version and language). */
export function localize(app: AppDef, lang: string): AppDef {
   const key = `${app.id}|${app.specHash}|${lang}`;
   let out = cache.get(key);
   if (!out) {
      for (const k of cache.keys()) if (k.startsWith(`${app.id}|`) && !k.startsWith(`${app.id}|${app.specHash}|`)) cache.delete(k);
      out = structuredClone(app);
      out.lang = lang;
      walk(out, translator(app.i18n, lang));
      cache.set(key, out);
   }
   return out;
}

/** Calls tr on every user-visible text of the application and stores the result back (in place). */
function walk(app: AppDef, tr: (s: string) => string): void {
   const done = new Set<object>();       // objects shared between places (an item in its region and in itemsByName)
   const once = (o: object) => { if (done.has(o)) return false; done.add(o); return true; };
   const t = (s: string | null | undefined) => (s === null || s === undefined ? s : tr(s)) as string;
   const lov = (l: LovDef | null | undefined) => {
      if (l?.static && once(l)) for (const e of l.static) e.display = t(e.display);
   };
   const item = (i: ItemDef) => {
      if (!once(i)) return;
      i.label = t(i.label); i.help = t(i.help); i.placeholder = t(i.placeholder); i.nullDisplay = t(i.nullDisplay);
      lov(i.lov);
   };
   const nav = (n: NavDef) => { if (once(n)) { n.label = t(n.label); n.children.forEach(nav); } };
   const region = (r: RegionDef) => {
      if (!once(r)) return;
      r.title = t(r.title); r.emptyText = t(r.emptyText);
      if (r.type === 'static') r.source = t(r.source);   // the HTML of a static region, translated as one block
      for (const c of r.columns) {
         c.label = t(c.label);
         if (c.edit) { c.edit.nullDisplay = t(c.edit.nullDisplay); lov(c.edit.lov); }
      }
      r.items.forEach(item);
      for (const b of r.buttons) if (once(b)) { b.label = t(b.label); b.confirm = t(b.confirm); }
      if (r.chart?.value_label) r.chart.value_label = t(r.chart.value_label);
      if (r.chart?.series) r.chart.series = r.chart.series.map(x => ({ ...x, label: t(x.label)! }));
      const d = r.display;
      if (d) {
         for (const k of ['title', 'subtitle', 'body', 'badge', 'meta'] as const) if (d[k] !== undefined) d[k] = t(d[k]);
         if (d.image?.alt !== undefined) d.image.alt = t(d.image.alt);
         for (const a of d.actions ?? []) a.label = t(a.label);
      }
      for (const e of r.entries) { e.label = t(e.label); e.description = t(e.description); e.badge = t(e.badge); }
      for (const f of r.facets) {
         const x = f as unknown as Record<string, unknown>;
         for (const k of ['label', 'help']) if (typeof x[k] === 'string') x[k] = t(x[k] as string);
         for (const range of (x.ranges as { label?: string }[] | undefined) ?? []) if (range.label) range.label = t(range.label);
         lov(x.lov as LovDef | undefined);
      }
   };

   app.name = t(app.name);
   for (const [k, v] of Object.entries(app.substitutions)) app.substitutions[k] = t(v);
   if (app.oidc?.buttonLabel) app.oidc.buttonLabel = t(app.oidc.buttonLabel);
   if (app.theme?.logo?.alt) app.theme.logo.alt = t(app.theme.logo.alt);
   for (const a of app.authz.values()) a.errorMsg = t(a.errorMsg);
   for (const [k, v] of Object.entries(app.errorHandling.constraints)) app.errorHandling.constraints[k] = t(v);
   app.nav.forEach(nav);
   for (const page of app.pages.values()) {
      page.name = t(page.name); page.title = t(page.title);
      page.regions.forEach(region);
      page.items.forEach(item);
      for (const b of page.buttons) if (once(b)) { b.label = t(b.label); b.confirm = t(b.confirm); }
      for (const v of page.validations) v.errorMsg = t(v.errorMsg);
      for (const p of page.processes) { p.successMsg = t(p.successMsg); p.errorMsg = t(p.errorMsg); }
      for (const da of page.dynamicActions) for (const a of [...da.actions, ...da.else]) if (a.message !== undefined) a.message = t(a.message);
   }
   for (const { item: i } of app.itemsByName.values()) item(i);
}
