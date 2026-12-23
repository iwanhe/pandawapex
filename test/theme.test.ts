import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { addDeveloper } from '../src/cli/commands.ts';
import {
   checkTheme, contrast, darkAccentOf, DARK, mix, nearestPassing, themeCss, themed, themeOf, themeVersion,
} from '../src/engine/theme.ts';
import { exportSpec, specToYaml } from '../src/spec/export.ts';
import { parseSpec, SpecError } from '../src/spec/import.ts';
import { Browser, field, formFields, setup, type Env } from './helpers.ts';

// Paket B: theme per application. `theme:` in the spec changes the design tokens through one stylesheet per application;
// the builder's Tampilan page edits it with a live preview.
const EMP = readFileSync(new URL('../examples/emp/app.yaml', import.meta.url), 'utf8');
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('rpx-test-logo')]);
const dataUri = (type: string, b: Buffer) => `data:${type};base64,${b.toString('base64')}`;

describe('colors and checks', () => {
   test('contrast and mixing follow WCAG', () => {
      assert.equal(Math.round(contrast('#ffffff', '#000000')), 21);
      assert.equal(contrast('#777777', '#777777'), 1);
      assert.equal(mix('#000000', '#ffffff', 0.5), '#808080');
   });

   test('the dark palette reads at least 4.5:1 (text, status colors, their tints); input borders 3:1', () => {
      for (const bg of ['color-bg', 'color-surface', 'color-surface-sunken']) {
         for (const fg of ['color-text', 'color-text-muted', 'color-danger', 'color-success', 'color-warning', 'color-info']) {
            assert.ok(contrast(DARK[fg], DARK[bg]) >= 4.5, `${fg} on ${bg}`);
         }
      }
      for (const s of ['danger', 'success', 'warning', 'info']) {
         assert.ok(contrast(DARK[`color-${s}`], DARK[`color-${s}-subtle`]) >= 4.5, s);
         assert.ok(contrast(DARK['color-text'], DARK[`color-${s}-subtle`]) >= 4.5, `text on ${s}`);
      }
      assert.ok(contrast(DARK['color-border-input'], DARK['color-surface']) >= 3);
   });

   test('a light main color that reads badly is refused with the nearest one that passes', () => {
      assert.deepEqual(checkTheme({ accent: '#0f766e' }), []);
      const [p] = checkTheme({ accent: '#f59e0b' });
      assert.match(p, /theme\.accent #f59e0b: kontras 1,9:1 .*Coba #[0-9a-f]{6}/);
      const fix = /Coba (#[0-9a-f]{6})/.exec(p)![1];
      assert.equal(fix, nearestPassing('#f59e0b', 'light'));
      assert.deepEqual(checkTheme({ accent: fix }), []);
      // in dark mode only the light accent is not used, so it is not checked
      assert.deepEqual(checkTheme({ accent: '#f59e0b', mode: 'dark' }), []);
      assert.match(checkTheme({ accent_dark: '#1e3a8a' })[0], /theme\.accent_dark #1e3a8a: kontras/);
   });

   test('the dark accent is derived until it reads on dark surfaces', () => {
      const d = darkAccentOf(themeOf({ accent: '#0f766e' }));
      assert.ok(contrast(d, DARK['color-surface-sunken']) >= 4.5);
      assert.equal(darkAccentOf(themeOf({ accent: '#0f766e', accent_dark: '#5eead4' })), '#5eead4');
   });

   test('logo: PNG, JPEG, WebP by their bytes, at most 64 KB; SVG and mismatched types refused', () => {
      assert.deepEqual(checkTheme({ logo: { image: dataUri('image/png', PNG) } }), []);
      assert.match(checkTheme({ logo: { image: dataUri('image/jpeg', PNG) } })[0], /disebut image\/jpeg, isinya image\/png/);
      assert.match(checkTheme({ logo: { image: dataUri('image/png', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')) } })[0], /bukan gambar PNG, JPEG, atau WebP/);
      assert.match(checkTheme({ logo: { image: 'data:image/svg+xml;base64,PHN2Zy8+' } })[0], /harus data:image/);
      const big = Buffer.concat([PNG, Buffer.alloc(70 * 1024)]);
      assert.match(checkTheme({ logo: { image: dataUri('image/png', big) } })[0], /maksimal 64 KB/);
   });
});

describe('the stylesheet', () => {
   test('light: the accent and its shades; compact; no corners; light navigation; scoped for the preview', () => {
      const t = themeOf({ accent: '#0f766e', density: 'compact', radius: 'none', navigation: 'light' });
      const css = themeCss(t);
      assert.match(css, /:root \{[\s\S]*--r-color-accent: #0f766e;[\s\S]*--r-color-on-accent: #ffffff;/);
      assert.match(css, /--r-control-h-md: 30px;/);
      assert.match(css, /--r-radius-md: 0;/);
      assert.match(css, /--r-color-nav-bg: #ffffff;/);
      assert.match(css, /color-scheme: light;/);
      assert.doesNotMatch(css, /prefers-color-scheme/);
      assert.match(themeCss(t, '.r-theme-preview'), /^\.r-theme-preview \{/m);
   });

   test('dark and auto: the dark palette, alone or behind the device setting', () => {
      const dark = themeCss(themeOf({ mode: 'dark' }));
      assert.match(dark, /--r-color-surface: #171c23;/);
      assert.match(dark, /color-scheme: dark;/);
      const auto = themeCss(themeOf({ accent: '#0f766e', mode: 'auto' }));
      assert.match(auto, /^:root \{\n  --r-color-accent: #0f766e;/m);
      assert.match(auto, /@media \(prefers-color-scheme: dark\) \{\n:root \{[\s\S]*--r-color-surface: #171c23;/);
      assert.match(auto, /color-scheme: light dark;/);
   });

   test('no theme: nothing to link; the version changes with the theme', () => {
      assert.equal(themed(themeOf({})), false);
      assert.equal(themed(themeOf({ radius: 'large' })), true);
      assert.notEqual(themeVersion(themeOf({ accent: '#0f766e' })), themeVersion(themeOf({ accent: '#7c3aed' })));
   });
});

describe('the spec', () => {
   test('the emp example has a theme; a bad accent and a bad mode are refused', () => {
      assert.equal(parseSpec(EMP).theme?.accent, '#0f766e');
      assert.match(EMP, /theme:\n {2}accent: "#0f766e"\n {2}mode: auto/);
      const problems = (text: string) => { try { parseSpec(text); return ''; } catch (e) { return (e as SpecError).problems.join('\n'); } };
      assert.match(problems(EMP.replace('accent: "#0f766e"', 'accent: "#fde047"')), /theme\.accent #fde047: kontras/);
      assert.match(problems(EMP.replace('mode: auto', 'mode: neon')), /\/theme\/mode must be equal to one of the allowed values/);
   });
});

let env: Env;
before(async () => { env = await setup(); });
after(async () => { await env?.close(); });

describe('runtime', () => {
   test('every page links the stylesheet with a version; it holds the tokens; header and login show the logo', async () => {
      const anon = new Browser(env);
      const login = (await anon.open(`${env.base}/1`)).body;
      const href = /<link rel="stylesheet" href="([^"]*\/theme\.css\?v=[0-9a-f]{12})">/.exec(login)?.[1];
      assert.ok(href, 'the login page links the theme');
      assert.match(login, /<div class="r-login__brand"><img class="r-login__logo" src="data:image\/png;base64,[^"]+" alt=""> Data Karyawan<\/div>/);
      const css = await anon.get(href!.replace(/&amp;/g, '&'));
      assert.equal(css.statusCode, 200);
      assert.match(String(css.headers['content-type']), /^text\/css/);
      assert.match(String(css.headers['cache-control']), /immutable/);
      assert.match(css.body, /--r-color-accent: #0f766e;/);
      assert.match(css.body, /@media \(prefers-color-scheme: dark\)/);
      const stale = await anon.get(`${env.base}/theme.css?v=lama`);
      assert.match(String(stale.headers['cache-control']), /max-age=300/);

      const b = new Browser(env);
      await b.login();
      const page = (await b.open(`${env.base}/1`)).body;
      assert.ok(page.includes(href!), 'the same stylesheet on application pages');
      assert.match(page, /<a class="r-header__app" href="[^"]*"><img class="r-header__logo" src="data:image\/png;base64,[^"]+" alt=""><span>Data Karyawan<\/span><\/a>/);
      // a dialog page has it too
      const dialog = (await b.open(`${env.base}/2?dialog=1`)).body;
      assert.ok(dialog.includes(href!));
   });

   test('an application without a theme links nothing', async () => {
      const plain = EMP.replace(/\ntheme:\n(?: {2}.*\n|\n(?= ))+/, '\n');
      assert.doesNotMatch(plain, /^theme:/m);
      const e = await setup(plain);
      try {
         const body = (await new Browser(e).open(`${e.base}/1`)).body;
         assert.doesNotMatch(body, /theme\.css/);
         assert.match(body, /<div class="r-login__brand"><svg/);
      } finally { await e.close(); }
   });
});

describe('builder: Tampilan', () => {
   async function developer() {
      await addDeveloper(env.pool, env.ws, 'admin', 'rahasia-123').catch(() => {});
      const dev = new Browser(env);
      const page = await dev.get('/builder/login');
      await dev.post('/builder/login', { __csrf: field(page.body, '__csrf')!, workspace: env.ws, username: 'admin', password: 'rahasia-123', return: '/builder' });
      return dev;
   }
   const spec = async () => parseSpec(specToYaml(await exportSpec(env.pool, env.ws, 'emp'), { workspace: env.ws, exportedBy: 't' }));
   function multipart(parts: ({ name: string; value: string } | { name: string; filename: string; type: string; data: Buffer })[]) {
      const boundary = '----rpxtheme' + Math.random().toString(16).slice(2);
      const chunks: Buffer[] = [];
      for (const p of parts) {
         chunks.push(Buffer.from(`--${boundary}\r\n`));
         if ('value' in p) chunks.push(Buffer.from(`Content-Disposition: form-data; name="${p.name}"\r\n\r\n${p.value}\r\n`));
         else chunks.push(Buffer.from(`Content-Disposition: form-data; name="${p.name}"; filename="${p.filename}"\r\nContent-Type: ${p.type}\r\n\r\n`), p.data, Buffer.from('\r\n'));
      }
      chunks.push(Buffer.from(`--${boundary}--\r\n`));
      return { payload: Buffer.concat(chunks), type: `multipart/form-data; boundary=${boundary}` };
   }
   async function postMultipart(dev: Browser, fields: Record<string, string>, logo?: { type: string; data: Buffer }) {
      const parts = [...Object.entries(fields).map(([name, value]) => ({ name, value })), ...(logo ? [{ name: 'logo', filename: 'logo.bin', ...logo }] : [])];
      const { payload, type } = multipart(parts);
      const cookie = [...dev.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
      return env.app.inject({ method: 'POST', url: '/builder/apps/emp/theme', payload, headers: { cookie, 'content-type': type } });
   }

   test('the page: form with the current theme, contrast figures, preview; the button on the application home', async () => {
      const dev = await developer();
      assert.match((await dev.open('/builder/apps/emp')).body, /href="\/builder\/apps\/emp\/theme">[\s\S]*?Tampilan</);
      const page = (await dev.open('/builder/apps/emp/theme')).body;
      assert.match(page, /id="th-accent" name="accent" value="#0f766e"/);
      assert.match(page, /name="mode" value="auto" checked/);
      assert.match(page, /<link rel="stylesheet" id="theme-preview-css" href="\/builder\/apps\/emp\/theme\/preview\.css\?accent=%230f766e&amp;/);
      assert.match(page, /Warna utama di atas latar putih: <strong>5,4:1<\/strong>/);
      assert.match(page, /enctype="multipart\/form-data"/);
      assert.match(page, /data-theme-preview/);

      const css = await dev.get('/builder/apps/emp/theme/preview.css?accent=%237c3aed&mode=auto&view=dark&density=compact');
      assert.match(css.body, /^\.r-theme-preview \{/m);
      assert.match(css.body, /--r-color-surface: #171c23;/);
      assert.match(css.body, /--r-control-h-md: 30px;/);
      const junk = await dev.get('/builder/apps/emp/theme/preview.css?accent=%3C%2Fstyle%3E&radius=x');
      assert.doesNotMatch(junk.body, /<\/style>|--r-color-accent/);
      const fig = await dev.get('/builder/apps/emp/theme/preview?accent=%23fde047&mode=light');
      assert.match(fig.body, /Kurang/);
      assert.match(fig.body, /Coba #[0-9a-f]{6}/);
      assert.equal((await new Browser(env).get('/builder/apps/emp/theme/preview.css')).statusCode, 303);
   });

   test('save: main color, mode, density, corners, navigation; defaults are left out of the spec', async () => {
      const dev = await developer();
      const page = (await dev.open('/builder/apps/emp/theme')).body;
      const r = await dev.post('/builder/apps/emp/theme', {
         ...formFields(page), accent: '#7C3AED', accent_dark: '', mode: 'dark', density: 'compact', radius: 'large', navigation: 'light', logo_alt: 'Logo Data Karyawan',
      });
      assert.equal(r.statusCode, 303);
      const t = (await spec()).theme!;
      assert.deepEqual({ ...t, logo: undefined }, { accent: '#7c3aed', mode: 'dark', density: 'compact', radius: 'large', navigation: 'light', logo: undefined });
      assert.equal(t.logo?.alt, 'Logo Data Karyawan');
      assert.match((await dev.open('/builder/apps/emp/theme')).body, /Tampilan disimpan/);

      const back = (await dev.open('/builder/apps/emp/theme')).body;
      await dev.post('/builder/apps/emp/theme', { ...formFields(back), accent: '#0f766e', mode: 'auto', density: 'comfortable', radius: 'medium', navigation: 'dark', logo_alt: '' });
      const t2 = (await spec()).theme!;
      assert.deepEqual(Object.keys(t2).sort(), ['accent', 'logo', 'mode']);
   });

   test('refused: not a color, a color that reads badly, a stale version, no CSRF; what was typed stays', async () => {
      const dev = await developer();
      const page = (await dev.open('/builder/apps/emp/theme')).body;
      const notHex = await dev.post('/builder/apps/emp/theme', { ...formFields(page), accent: 'hijau' });
      assert.equal(notHex.statusCode, 422);
      assert.match(notHex.body, /Warna utama harus ditulis #rrggbb/);
      assert.match(notHex.body, /name="accent" value="hijau"/);
      const pale = await dev.post('/builder/apps/emp/theme', { ...formFields(page), accent: '#fde047', mode: 'light' });
      assert.equal(pale.statusCode, 422);
      assert.match(pale.body, /theme\.accent #fde047: kontras .*Coba #/);
      const stale = await dev.post('/builder/apps/emp/theme', { ...formFields(page), version: 'lama', accent: '#0f766e' });
      assert.equal(stale.statusCode, 409);
      assert.match(stale.body, /sudah diubah developer lain/);
      const csrf = await dev.post('/builder/apps/emp/theme', { ...formFields(page), __csrf: 'x' });
      assert.equal(csrf.statusCode, 403);
   });

   test('logo: upload a PNG, refuse an SVG and a large file, remove it; reset to the default look', async () => {
      const dev = await developer();
      let page = (await dev.open('/builder/apps/emp/theme')).body;
      const ok = await postMultipart(dev, { ...formFields(page), logo_alt: 'Logo baru' }, { type: 'image/png', data: PNG });
      assert.equal(ok.statusCode, 303);
      assert.equal((await spec()).theme!.logo!.image, dataUri('image/png', PNG));

      page = (await dev.open('/builder/apps/emp/theme')).body;
      const svg = await postMultipart(dev, formFields(page), { type: 'image/svg+xml', data: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>') });
      assert.equal(svg.statusCode, 422);
      assert.match(svg.body, /Logo harus berupa gambar PNG, JPEG, atau WebP/);
      const big = await postMultipart(dev, formFields(page), { type: 'image/png', data: Buffer.concat([PNG, Buffer.alloc(70 * 1024)]) });
      assert.equal(big.statusCode, 422);
      assert.match(big.body, /Logo terlalu besar/);

      const removed = await dev.post('/builder/apps/emp/theme', { ...formFields(page), logo_remove: '1' });
      assert.equal(removed.statusCode, 303);
      assert.equal((await spec()).theme!.logo, undefined);

      page = (await dev.open('/builder/apps/emp/theme')).body;
      await dev.post('/builder/apps/emp/theme', { ...formFields(page), reset: '1' });
      assert.equal((await spec()).theme, undefined);
      assert.match((await dev.open('/builder/apps/emp/theme')).body, /Tampilan bawaan dipakai lagi/);
   });
});
