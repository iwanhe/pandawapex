import { createHash } from 'node:crypto';

// Paket B: theme per application (padanan APEX Theme Roller / theme style). A theme only changes design tokens
// (tokens.css); the components never change. The engine writes one small stylesheet per application from the spec
// (`theme:`), served from the application's own address, so the Content Security Policy (style-src 'self') holds and
// pages carry no inline style.
//
// spec:
//   theme:
//     accent: "#0f766e"        main color (buttons, links, focus); must read 4.5:1 on white and on its own tint
//     accent_dark: "#5eead4"   main color in dark mode (optional; derived from accent when absent)
//     mode: light | dark | auto   auto follows the device setting
//     density: comfortable | compact
//     radius: none | small | medium | large
//     navigation: dark | light   header and side navigation
//     logo: { image: "data:image/png;base64,...", alt: "..." }   PNG, JPEG or WebP, at most 64 KB

export type ThemeMode = 'light' | 'dark' | 'auto';
export interface ThemeDef {
   accent: string | null; accentDark: string | null; mode: ThemeMode;
   density: 'comfortable' | 'compact'; radius: 'none' | 'small' | 'medium' | 'large'; navigation: 'dark' | 'light';
   logo: { image: string; alt: string } | null;
}
export interface ThemeSpec {
   accent?: string; accent_dark?: string; mode?: ThemeMode; density?: ThemeDef['density']; radius?: ThemeDef['radius'];
   navigation?: ThemeDef['navigation']; logo?: { image: string; alt?: string };
}

export const DEFAULT_THEME: ThemeDef = {
   accent: null, accentDark: null, mode: 'light', density: 'comfortable', radius: 'medium', navigation: 'dark', logo: null,
};

export function themeOf(t: ThemeSpec | null | undefined): ThemeDef {
   if (!t) return { ...DEFAULT_THEME };
   return {
      accent: t.accent?.toLowerCase() ?? null, accentDark: t.accent_dark?.toLowerCase() ?? null, mode: t.mode ?? 'light',
      density: t.density ?? 'comfortable', radius: t.radius ?? 'medium', navigation: t.navigation ?? 'dark',
      logo: t.logo ? { image: t.logo.image, alt: t.logo.alt ?? '' } : null,
   };
}

/** whether the theme changes anything (no stylesheet is linked otherwise) */
export function themed(t: ThemeDef): boolean {
   return !!(t.accent || t.accentDark) || t.mode !== 'light' || t.density !== 'comfortable' || t.radius !== 'medium' || t.navigation !== 'dark';
}

// ---------------------------------------------------------------- colors

type Rgb = [number, number, number];
const hexRe = /^#[0-9a-f]{6}$/i;
export const isHex = (s: string) => hexRe.test(s);
const rgb = (hex: string): Rgb => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
const hex = (c: Rgb) => `#${c.map(v => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`;
/** a mixed with b: t = 0 gives a, t = 1 gives b */
export const mix = (a: string, b: string, t: number) => { const x = rgb(a), y = rgb(b); return hex([0, 1, 2].map(i => x[i] + (y[i] - x[i]) * t) as Rgb); };

function luminance(c: string): number {
   const [r, g, b] = rgb(c).map(v => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
   return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** WCAG 2 contrast ratio */
export function contrast(a: string, b: string): number {
   const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
   return (x + 0.05) / (y + 0.05);
}
export const ratio = (n: number) => `${(Math.floor(n * 10) / 10).toLocaleString('id-ID')}:1`;

// ---------------------------------------------------------------- token sets

const LIGHT = { surface: '#ffffff', sunken: '#edf0f3', bg: '#f3f4f6', text: '#15191e', textMuted: '#535c68' };

/** dark mode: every token the components read; text and status colors read at least 4.5:1 on surface, bg, and their tints */
export const DARK: Record<string, string> = {
   'color-bg': '#0f1318', 'color-surface': '#171c23', 'color-surface-sunken': '#1f252d',
   'color-border': '#2d343e', 'color-border-strong': '#3c4450', 'color-border-input': '#7f8995',
   'color-text': '#e8ebef', 'color-text-muted': '#a8b1bd',
   'color-danger': '#ff8f87', 'color-danger-subtle': '#3a1a19',
   'color-success': '#6fd39a', 'color-success-subtle': '#12301f',
   'color-warning': '#f2bb5c', 'color-warning-subtle': '#33260d',
   'color-info': '#71c6ef', 'color-info-subtle': '#0f2b3a',
   'color-nav-bg': '#0b0e12', 'color-nav-active-bg': '#232a34', 'color-nav-text': '#eef1f5', 'color-nav-text-muted': '#a7b0bc',
   'shadow-region': '0 1px 2px rgba(0,0,0,.4)', 'shadow-pop': '0 8px 24px rgba(0,0,0,.5), 0 2px 6px rgba(0,0,0,.4)',
   'shadow-dialog': '0 24px 48px rgba(0,0,0,.6)',
   // chart palette, the same eight hues stepped for the dark surface (all >= 3:1 on #171c23; worst adjacent CVD ΔE 10.1)
   'chart-1': '#338ced', 'chart-2': '#e76624', 'chart-3': '#00a888', 'chart-4': '#d28e05',
   'chart-5': '#e24d8b', 'chart-6': '#0aac23', 'chart-7': '#9887ef', 'chart-8': '#eb6263', 'chart-other': '#7d848e',
};
export const DEFAULT_ACCENT = '#2456c4';
const DARK_ON_ACCENT = '#0b1220';

const DENSITY_COMPACT: Record<string, string> = {
   'space-4': '8px', 'space-5': '12px', 'space-6': '16px', 'space-7': '20px', 'grid-gap': '12px', 'content-pad': '16px',
   'control-h-sm': '24px', 'control-h-md': '30px', 'control-h-lg': '36px',
};
const RADIUS: Record<ThemeDef['radius'], [string, string, string]> = {
   none: ['0', '0', '0'], small: ['2px', '3px', '6px'], medium: ['4px', '6px', '10px'], large: ['6px', '10px', '16px'],
};

interface AccentSet { accent: string; hover: string; subtle: string; onAccent: string }
function lightAccent(a: string): AccentSet {
   return { accent: a, hover: mix(a, '#000000', 0.18), subtle: mix(LIGHT.surface, a, 0.1), onAccent: '#ffffff' };
}
function darkAccent(a: string): AccentSet {
   return { accent: a, hover: mix(a, '#ffffff', 0.2), subtle: mix(DARK['color-surface'], a, 0.2), onAccent: DARK_ON_ACCENT };
}

/** the problems of an accent in one mode (contrast for links, focus, buttons and tinted rows), or [] */
function accentProblems(set: AccentSet, mode: 'light' | 'dark'): string[] {
   const bgs = mode === 'light' ? [LIGHT.surface, LIGHT.bg, set.subtle] : [DARK['color-surface'], DARK['color-bg'], DARK['color-surface-sunken'], set.subtle];
   const out: string[] = [];
   const worst = Math.min(...bgs.map(b => contrast(set.accent, b)));
   if (worst < 4.5) out.push(`kontras ${ratio(worst)} di atas latar (minimal 4,5:1)`);
   const on = contrast(set.accent, set.onAccent);
   if (on < 4.5) out.push(`teks tombol ${ratio(on)} (minimal 4,5:1)`);
   const text = mode === 'light' ? LIGHT.text : DARK['color-text'];
   const rowText = contrast(text, set.subtle);
   if (rowText < 4.5) out.push(`teks di baris terpilih ${ratio(rowText)} (minimal 4,5:1)`);
   return out;
}

/** the nearest color to `a` that passes in that mode: darker for light mode, lighter for dark mode */
export function nearestPassing(a: string, mode: 'light' | 'dark'): string {
   const toward = mode === 'light' ? '#000000' : '#ffffff';
   const make = mode === 'light' ? lightAccent : darkAccent;
   for (let i = 0; i <= 100; i++) {
      const c = mix(a, toward, i / 100);
      if (!accentProblems(make(c), mode).length) return c;
   }
   return mode === 'light' ? DEFAULT_ACCENT : '#8ab4ff';
}

/** the accent used in dark mode: the one given, or the light accent lightened until it passes */
export function darkAccentOf(t: ThemeDef): string {
   if (t.accentDark) return t.accentDark;
   return nearestPassing(t.accent ?? DEFAULT_ACCENT, 'dark');
}

/** contrast figures shown in the builder: [label, ratio, passes] */
export function contrastReport(t: ThemeDef): { label: string; value: number; ok: boolean }[] {
   const l = lightAccent(t.accent ?? DEFAULT_ACCENT), d = darkAccent(darkAccentOf(t));
   const rows: { label: string; value: number; ok: boolean }[] = [];
   const add = (label: string, value: number) => rows.push({ label, value, ok: value >= 4.5 });
   if (t.mode !== 'dark') {
      add('Warna utama di atas latar putih', contrast(l.accent, LIGHT.surface));
      add('Warna utama di atas baris terpilih', contrast(l.accent, l.subtle));
      add('Teks putih di tombol utama', contrast(l.accent, l.onAccent));
   }
   if (t.mode !== 'light') {
      add('Warna utama (gelap) di atas latar gelap', Math.min(contrast(d.accent, DARK['color-surface']), contrast(d.accent, DARK['color-surface-sunken'])));
      add('Teks di tombol utama (gelap)', contrast(d.accent, d.onAccent));
   }
   return rows;
}

// ---------------------------------------------------------------- spec checks

const LOGO_MAX = 64 * 1024;
const LOGO_TYPES: Record<string, (b: Buffer) => boolean> = {
   'image/png': b => b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
   'image/jpeg': b => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
   'image/webp': b => b.length > 12 && b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP',
};
/** the type of a logo from its bytes, or null when it is not a PNG, JPEG or WebP */
export function logoType(b: Buffer): string | null {
   for (const [t, ok] of Object.entries(LOGO_TYPES)) if (ok(b)) return t;
   return null;
}
export const LOGO_MAX_KB = LOGO_MAX / 1024;

/** problems with a spec's theme, as import errors */
export function checkTheme(t: ThemeSpec | undefined): string[] {
   if (!t) return [];
   const out: string[] = [];
   const def = themeOf(t);
   if (t.accent && def.mode !== 'dark') {
      const p = accentProblems(lightAccent(def.accent!), 'light');
      if (p.length) out.push(`theme.accent ${t.accent}: ${p.join('; ')}. Coba ${nearestPassing(def.accent!, 'light')}`);
   }
   if (t.accent_dark) {
      const p = accentProblems(darkAccent(def.accentDark!), 'dark');
      if (p.length) out.push(`theme.accent_dark ${t.accent_dark}: ${p.join('; ')}. Coba ${nearestPassing(def.accentDark!, 'dark')}`);
   }
   if (t.logo) {
      const m = /^data:(image\/[a-z]+);base64,([A-Za-z0-9+/]+={0,2})$/.exec(t.logo.image);
      if (!m) out.push('theme.logo.image: harus data:image/png;base64,… (PNG, JPEG, atau WebP)');
      else {
         const bytes = Buffer.from(m[2], 'base64');
         const real = logoType(bytes);
         if (!real) out.push('theme.logo.image: isinya bukan gambar PNG, JPEG, atau WebP');
         else if (real !== m[1]) out.push(`theme.logo.image: disebut ${m[1]}, isinya ${real}`);
         if (bytes.length > LOGO_MAX) out.push(`theme.logo.image: ${Math.ceil(bytes.length / 1024)} KB, maksimal ${LOGO_MAX_KB} KB`);
      }
   }
   return out;
}

// ---------------------------------------------------------------- the stylesheet

const block = (sel: string, vars: Record<string, string>) =>
   `${sel} {\n${Object.entries(vars).map(([k, v]) => `  --r-${k}: ${v};`).join('\n')}\n}\n`;
const accentVars = (s: AccentSet) => ({
   'color-accent': s.accent, 'color-accent-hover': s.hover, 'color-accent-subtle': s.subtle,
   'color-on-accent': s.onAccent, 'color-focus': s.accent,
});
const LIGHT_NAV = (dark: boolean): Record<string, string> => dark
   ? { 'color-nav-bg': DARK['color-surface'], 'color-nav-active-bg': DARK['color-surface-sunken'], 'color-nav-text': DARK['color-text'], 'color-nav-text-muted': DARK['color-text-muted'] }
   : { 'color-nav-bg': LIGHT.surface, 'color-nav-active-bg': LIGHT.sunken, 'color-nav-text': LIGHT.text, 'color-nav-text-muted': LIGHT.textMuted };

/**
 * The stylesheet of a theme. `scope` is the selector the tokens are set on: `:root` for the application, a class for
 * the builder's preview (custom properties are inherited, so the components inside follow it).
 */
export function themeCss(t: ThemeDef, scope = ':root'): string {
   const common: Record<string, string> = {};
   if (t.density === 'compact') Object.assign(common, DENSITY_COMPACT);
   if (t.radius !== 'medium') { const [s, m, l] = RADIUS[t.radius]; Object.assign(common, { 'radius-sm': s, 'radius-md': m, 'radius-lg': l }); }
   const light: Record<string, string> = { ...common, ...(t.accent ? accentVars(lightAccent(t.accent)) : {}), ...(t.navigation === 'light' ? LIGHT_NAV(false) : {}) };
   const dark: Record<string, string> = { ...common, ...DARK, ...accentVars(darkAccent(darkAccentOf(t))), ...(t.navigation === 'light' ? LIGHT_NAV(true) : {}) };
   const head = '/* pandawapex theme: generated from the application spec (theme:) */\n';
   const scheme = (s: string) => `${scope} { color-scheme: ${s}; }\n`;
   if (t.mode === 'light') return head + block(scope, light) + scheme('light');
   if (t.mode === 'dark') return head + block(scope, dark) + scheme('dark') + darkFixes(scope);
   return head + block(scope, light) + scheme('light dark')
      + `@media (prefers-color-scheme: dark) {\n${block(scope, dark)}${darkFixes(scope)}}\n`;
}

// a few component rules are tuned for light surfaces
const darkFixes = (scope: string) => `${scope} .r-dialog::backdrop { background: rgba(0, 0, 0, .6); }\n`;

/** a short version for the stylesheet's address, so a changed theme is fetched again */
export function themeVersion(t: ThemeDef): string {
   return createHash('sha256').update(JSON.stringify({ ...t, logo: null })).digest('hex').slice(0, 12);
}
