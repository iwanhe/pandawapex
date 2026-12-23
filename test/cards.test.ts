import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseSpec } from '../src/spec/import.ts';
import { exportSpec } from '../src/spec/export.ts';
import { imageType } from '../src/engine/collection.ts';
import { Browser, setup, type Env } from './helpers.ts';

// Paket B: cards and content rows complete. An image per entry from a bytea column (served only for rows the region's
// query returns, with a key signed for the session), up to three action buttons per entry, and a search box.
let env: Env;
before(async () => { env = await setup(); });
after(async () => { await env?.close(); });

const EMP = readFileSync(new URL('../examples/emp/app.yaml', import.meta.url), 'utf8');
const unesc = (s: string) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
const imgSrcs = (body: string) => [...body.matchAll(/<img class="r-card__media[^"]*" src="([^"]+)" alt="([^"]*)"/g)].map(m => ({ src: unesc(m[1]), alt: unesc(m[2]) }));
const titles = (body: string) => [...body.matchAll(/<h3 class="r-card__title">([^<]*)</g)].map(m => m[1].trim());

async function as(user: string): Promise<Browser> {
   const b = new Browser(env);
   await b.login(user);
   return b;
}

describe('spec', () => {
   const region = (display: string, type = 'cards') => EMP.replace(/(  - page: 10[\s\S]*?type: )cards([\s\S]*?display:\n)[\s\S]*$/,
      `$1${type}$2${display}\n`);

   test('the example is accepted, and image / actions / search come back from export unchanged', async () => {
      parseSpec(EMP);
      const spec = await exportSpec(env.pool, env.ws, 'emp');
      const d = spec.pages.find(p => p.page === 10)!.regions![0].display as unknown as Record<string, unknown>;
      assert.deepEqual(d.image, { column: 'FOTO', key: 'EMPNO', mime_column: 'FOTO_MIME', alt: 'Foto #NAMA#' });
      assert.deepEqual(d.search, ['NAMA', 'JABATAN', 'DEPARTEMEN']);
      assert.deepEqual((d.actions as { label: string }[]).map(a => a.label), ['Ubah', 'Usulkan gaji']);
      assert.deepEqual((d.actions as Record<string, unknown>[])[0], {
         label: 'Ubah', link: { page: 2, items: { P2_EMPNO: '#EMPNO#' }, clear_cache: '2' }, icon: 'pencil', authorization: 'pengelola_sdm' });
   });

   test('mistakes are refused with where they are', () => {
      const base = `          title: "#NAMA#"\n`;
      const cases: [string, string, RegExp][] = [
         [`${base}          image: { column: FOTO, key: EMPNO }`, 'list', /display.image and display.actions apply to cards and content_row/],
         [`${base}          image: { column: FOTO, key: EMPNO, position: top }`, 'content_row', /display.image.position applies to cards/],
         [`${base}          search: [NAMA, nama]`, 'cards', /display.search names NAMA twice/],
         [`${base}          actions:\n            - { label: Buka, link: { page: 99 } }`, 'cards', /action "Buka": target page 99 does not exist/],
         [`${base}          actions:\n            - { label: Buka, link: { page: 2 }, authorization: tidak_ada }`, 'cards', /action "Buka": authorization "tidak_ada" is not defined/],
         [`${base}          image: { column: FOTO }`, 'cards', /key/],
         [`${base}          actions: [{ label: A, link: { page: 1 } }, { label: B, link: { page: 1 } }, { label: C, link: { page: 1 } }, { label: D, link: { page: 1 } }]`, 'cards', /actions/],
      ];
      for (const [display, type, re] of cases) {
         assert.throws(() => parseSpec(region(display, type)), re, `should be refused: ${display}`);
      }
   });
});

describe('cards with images, actions and search (emp page 10)', () => {
   test('photos where there is one, an empty frame elsewhere; actions only for the SDM group', async () => {
      const b = await as('iwan');
      const page = (await b.open(`${env.base}/10`)).body;
      assert.deepEqual(titles(page), ['Agus Prasetyo', 'Bambang Sutrisno', 'Dewi Lestari', 'Maria Ulfa', 'Rina Kartikasari', 'Sri Wahyuni', 'Yusuf Hidayat']);
      assert.deepEqual(imgSrcs(page).map(i => i.alt), ['Foto Dewi Lestari', 'Foto Sri Wahyuni', 'Foto Yusuf Hidayat']);
      assert.equal(page.match(/r-card__media r-media--none/g)?.length, 4);
      assert.equal(page.match(/role="group" aria-label="Aksi /g)?.length, 7);
      assert.match(page, /aria-label="Aksi Dewi Lestari"><a class="r-btn r-btn--sm" href="[^"]*P2_EMPNO=\d+[^"]*cs=[^"]+"[^>]*data-dialog[^>]*>.*Ubah<\/a><a class="r-btn r-btn--sm r-btn--ghost" href="[^"]*P9_EMPNO=/s);

      const tamu = await as('tamu');
      const guest = (await tamu.open(`${env.base}/10`)).body;
      assert.equal(titles(guest).length, 7);
      assert.doesNotMatch(guest, /aria-label="Aksi /, 'no page the guest may open, so no buttons');
      assert.equal(imgSrcs(guest).length, 3);
   });

   test('an image is served only with the key signed for this session, and only while the query returns its row', async () => {
      const b = await as('iwan');
      const [dewi] = imgSrcs((await b.open(`${env.base}/10`)).body).filter(i => i.alt === 'Foto Dewi Lestari');
      const ok = await b.get(dewi.src);
      assert.equal(ok.statusCode, 200);
      assert.equal(ok.headers['content-type'], 'image/png');
      assert.match(String(ok.headers['cache-control']), /private/);
      const stored = (await env.pool.query(`select foto from ${env.schema}.karyawan where nama = 'Dewi Lestari'`)).rows[0].foto as Buffer;
      assert.ok(ok.rawPayload.equals(stored));

      const u = new URL(dewi.src, 'http://x');
      const other = Number(u.searchParams.get('k')) + 1;
      assert.equal((await b.get(`${u.pathname}?k=${other}&s=${u.searchParams.get('s')}`)).statusCode, 404, 'another key with this signature');
      assert.equal((await b.get(`${u.pathname}?k=${u.searchParams.get('k')}`)).statusCode, 404, 'no signature');
      const stranger = await as('iwan');
      await stranger.open(`${env.base}/10`);
      assert.equal((await stranger.get(dewi.src)).statusCode, 404, 'signed for another session');
      assert.equal((await new Browser(env).get(dewi.src)).statusCode, 401, 'no session');

      await env.pool.query(`update ${env.schema}.karyawan set aktif = false where nama = 'Dewi Lestari'`);
      try {
         assert.equal((await b.get(dewi.src)).statusCode, 404, 'the query no longer returns the row');
      } finally {
         await env.pool.query(`update ${env.schema}.karyawan set aktif = true where nama = 'Dewi Lestari'`);
      }
      await env.pool.query(`update ${env.schema}.karyawan set foto_mime = 'image/jpeg' where nama = 'Dewi Lestari'`);
      try {
         assert.equal((await b.get(dewi.src)).statusCode, 404, 'stored type that does not match the bytes');
      } finally {
         await env.pool.query(`update ${env.schema}.karyawan set foto_mime = 'image/png' where nama = 'Dewi Lestari'`);
      }
   });

   test('search: kept per session, any case, wildcards are plain text; reset', async () => {
      const b = await as('iwan');
      const r = await b.get(`${env.base}/10?direktori__q=GUDANG`);
      assert.equal(r.statusCode, 303, 'applied once, then a clean address');
      assert.equal(r.headers.location, `${env.base}/10`);
      const found = (await b.open(`${env.base}/10`)).body;
      assert.deepEqual(titles(found), ['Agus Prasetyo', 'Sri Wahyuni']);
      assert.match(found, /role="status">Hasil pencarian &quot;GUDANG&quot;/);
      assert.match(found, /name="direktori__q" value="GUDANG"/);
      assert.match(found, /href="[^"]*direktori__reset=1[^"]*">Atur ulang/);

      const other = await as('iwan');
      assert.equal(titles((await other.open(`${env.base}/10`)).body).length, 7, 'another session has its own search');

      for (const q of ['%', 'a_u']) {
         await b.open(`${env.base}/10?direktori__q=${encodeURIComponent(q)}`);
         const none = (await b.open(`${env.base}/10`)).body;
         assert.deepEqual(titles(none), [], q);
         assert.match(none, /Tidak ada yang cocok/);
      }
      await b.open(`${env.base}/10?direktori__q=${encodeURIComponent("'; drop table karyawan; --")}`);
      assert.deepEqual(titles((await b.open(`${env.base}/10`)).body), []);
      await b.open(`${env.base}/10?direktori__reset=1`);
      assert.equal(titles((await b.open(`${env.base}/10`)).body).length, 7);
   });
});

describe('content row with an image and an action (emp page 5)', () => {
   test('a thumbnail where there is a photo, else the initials; the action is offered to the SDM group only', async () => {
      const b = await as('iwan');
      const page = (await b.open(`${env.base}/5`)).body;
      const terbaru = page.slice(page.indexOf('aria-label="Karyawan terbaru"'));
      assert.match(terbaru, /<img class="r-crow__media" src="[^"]*\/5\/region\/terbaru\/image\?k=\d+&amp;s=[^"]+" alt=""/);
      assert.doesNotMatch(terbaru, /r-media--none/);
      assert.match(terbaru, /r-avatar--text" aria-hidden="true">MU</, 'Maria Ulfa has no photo');
      assert.match(terbaru, /class="r-crow__actions" role="group" aria-label="Aksi [^"]+"><a class="r-btn r-btn--sm r-btn--ghost" href="[^"]*P4_EMPNO=/);
      const tamu = await as('tamu');
      assert.doesNotMatch((await tamu.open(`${env.base}/5`)).body, /r-crow__actions/);
   });
});

describe('image types', () => {
   const png = Buffer.from('89504e470d0a1a0a0000', 'hex');
   const jpg = Buffer.from('ffd8ffe000104a464946', 'hex');
   test('known image types from the bytes; a stored type must agree; never SVG or anything else', () => {
      assert.equal(imageType(png, null), 'image/png');
      assert.equal(imageType(png, 'image/png'), 'image/png');
      assert.equal(imageType(jpg, 'image/jpg'), 'image/jpeg');
      assert.equal(imageType(Buffer.from('GIF89a......'), null), 'image/gif');
      assert.equal(imageType(Buffer.from('RIFF\0\0\0\0WEBPVP8 '), null), 'image/webp');
      assert.equal(imageType(png, 'image/jpeg'), null);
      assert.equal(imageType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), 'image/svg+xml'), null);
      assert.equal(imageType(Buffer.from('%PDF-1.7'), 'image/png'), null);
   });
});
