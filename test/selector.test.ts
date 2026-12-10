import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSpec, SpecError } from '../src/spec/import.ts';
import { Browser, setup, type Env } from './helpers.ts';

// A1 sesi 2: region_selector (tabs / jump links over other regions) and dynamic_content (HTML from PL/pgSQL).
// Spec checks, rendering, hidden members, escaping and errors. The browser side (tab keys, remembered tab, axe)
// is in e2e/regions.spec.ts.

const problems = (text: string) => {
   try { parseSpec(text); } catch (e) { if (e instanceof SpecError) return e.problems.join('\n'); throw e; }
   return '';
};
const page = (regions: string) => `
app: emp
name: Uji pemilih
parsing_schema: demo_app
authorization:
  - { name: admin, type: group_member, source: ADMIN, error_msg: Khusus admin. }
pages:
  - page: 1
    name: Satu
    regions:
${regions}
`;
const two = `      - { static_id: a, title: A, type: static, source: { html: "<p>a</p>" } }
      - { static_id: b, title: B, type: static, source: { html: "<p>b</p>" } }`;

describe('region selector and dynamic content: spec checks', () => {
   test('valid: tabs, scroll and dynamic content', () => {
      assert.equal(problems(page(`      - { static_id: tab, type: region_selector, regions: [a, b], remember: false }
      - { static_id: nav, type: region_selector, mode: scroll, regions: [c] }
${two}
      - static_id: c
        title: C
        type: dynamic_content
        source: { plpgsql: "return '<p>c</p>';" }`)), '');
   });

   const cases: [string, string, RegExp][] = [
      ['selector without regions', `      - { static_id: s, type: region_selector }\n${two}`, /s: region_selector needs regions/],
      ['unknown region', `      - { static_id: s, type: region_selector, regions: [a, x] }\n${two}`, /regions names x, which is not a region on this page/],
      ['a selector inside a selector', `      - { static_id: s, type: region_selector, regions: [t] }\n      - { static_id: t, title: T, type: region_selector, regions: [a] }\n${two}`, /t is a region_selector itself/],
      ['one region in two selectors', `      - { static_id: s, type: region_selector, regions: [a] }\n      - { static_id: t, type: region_selector, mode: scroll, regions: [a] }\n${two}`, /a is already shown by region_selector s/],
      ['col_span on a tab', `      - { static_id: s, type: region_selector, regions: [a] }\n      - { static_id: a, title: A, type: static, col_span: 6 }`, /a is shown as a tab, so its col_span \/ new_row do not apply/],
      ['a tab without title', `      - { static_id: s, type: region_selector, regions: [a] }\n      - { static_id: a, type: static }`, /a needs a title \(it is the tab label\)/],
      ['a jump link without title', `      - { static_id: s, type: region_selector, mode: scroll, regions: [a] }\n      - { static_id: a, type: static }`, /a needs a title \(it is the link text\)/],
      ['remember in scroll mode', `      - { static_id: s, type: region_selector, mode: scroll, regions: [a], remember: true }\n${two}`, /remember only applies to mode tabs/],
      ['regions on another type', `      - { static_id: s, type: static, regions: [a] }\n${two}`, /regions, mode and remember only apply to region_selector/],
      ['source on a selector', `      - { static_id: s, type: region_selector, regions: [a], source: { html: x } }\n${two}`, /a region_selector has no source, items, columns or buttons/],
      ['empty regions list', `      - { static_id: s, type: region_selector, regions: [] }\n${two}`, /regions/],
      ['dynamic content without code', `      - { static_id: d, type: dynamic_content }`, /d: dynamic_content needs source.plpgsql/],
      ['dynamic content from SQL', `      - { static_id: d, type: dynamic_content, source: { sql: "select 1", plpgsql: "return 'x';" } }`, /dynamic_content reads source.plpgsql only/],
      ['plpgsql on a static region', `      - { static_id: d, type: static, source: { plpgsql: "return 'x';" } }`, /source.plpgsql only applies to dynamic_content/],
   ];
   for (const [name, regions, re] of cases) {
      test(`rejected: ${name}`, () => assert.match(problems(page(regions)), re));
   }
});

describe('region selector and dynamic content: render', () => {
   let env: Env;
   before(async () => { env = await setup(); });
   after(async () => { await env?.close(); });

   const count = (s: string, re: RegExp) => (s.match(new RegExp(re.source, 'g')) ?? []).length;

   test('emp page 5: tabs "Rincian" with the report and the dynamic content inside it, once', async () => {
      const b = new Browser(env);
      await b.login();
      const p = await b.open(`${env.base}/5`);
      assert.equal(p.statusCode, 200);
      // the selector is the last region on the page: everything from it to the end of the form
      const start = p.body.indexOf('<section class="r-region r-tabs" id="rincian" data-selector="tabs" data-remember aria-labelledby="r-rincian-title">');
      assert.ok(start > 0, 'the selector is a region of its own');
      const sel = ['', p.body.slice(start, p.body.indexOf('</form>', start))];
      assert.deepEqual([...sel[1].matchAll(/<a class="r-tabs__tab" href="#([a-z_]+)" id="rincian-tab-\1" data-tab="\1">([^<]+)<\/a>/g)].map(m => [m[1], m[2]]),
         [['per_jabatan', 'Per jabatan'], ['sorotan', 'Masa kerja terlama']]);
      assert.match(sel[1], /<nav class="r-tabs__list" aria-label="Rincian" data-tablist>/);
      assert.match(sel[1], /<div class="r-tabs__panel" id="rincian-panel-per_jabatan" data-tab-panel="per_jabatan"><section class="r-region r-region--in-tabs" id="per_jabatan">/);
      // the tab is the label: no second heading in the panel
      assert.doesNotMatch(sel[1], /id="r-per_jabatan-title"/);
      assert.equal(count(p.body, /id="per_jabatan"/), 1, 'rendered inside the tabs only');
      assert.equal(count(p.body, /id="sorotan"/), 1);
      assert.match(sel[1], /<th scope="col">Jabatan<\/th>/);
      // dynamic content: the HTML the code returned
      assert.match(sel[1], /<div class="r-dynamic"><p>Lima karyawan aktif yang paling lama bekerja:<\/p><ol><li><strong>[^<]+<\/strong>, sejak \d\d-\d\d-\d{4}<\/li>/);
   });

   test('emp page 3: jump links in place, every region still on the page', async () => {
      const b = new Browser(env);
      await b.login();
      const p = await b.open(`${env.base}/3`);
      const nav = /<nav class="r-jump" id="isi_halaman" aria-label="Isi halaman" data-selector="scroll">([\s\S]*?)<\/nav>/.exec(p.body);
      assert.ok(nav);
      assert.deepEqual([...nav[1].matchAll(/href="#([a-z_]+)">([^<]+)</g)].map(m => [m[1], m[2]]),
         [['info', 'Tentang'], ['cara_pakai', 'Cara memakai'], ['bantuan', 'Bantuan']]);
      for (const id of ['info', 'cara_pakai', 'bantuan']) assert.match(p.body, new RegExp(`<section class="r-region" id="${id}" aria-labelledby`));
   });

   test('hidden regions get no tab; with none left the selector is not shown', async () => {
      const other = await setup(page(`      - { static_id: s, title: Pilih, type: region_selector, regions: [a, b, c] }
      - { static_id: a, title: A, type: static, source: { html: "<p>a</p>" }, condition: { never: true } }
      - { static_id: b, title: B, type: static, source: { html: "<p>b</p>" }, authorization: admin }
      - { static_id: c, title: C, type: static, source: { html: "<p>c</p>" } }
      - { static_id: kosong, type: region_selector, regions: [d] }
      - { static_id: d, title: D, type: static, source: { html: "<p>d</p>" }, condition: { never: true } }
      - { static_id: lompat, type: region_selector, mode: scroll, regions: [e, f] }
      - { static_id: e, title: E, type: static, source: { html: "<p>e</p>" }, condition: { never: true } }
      - { static_id: f, title: F, type: static, source: { html: "<p>f</p>" } }`));
      try {
         const b = new Browser(other);
         await b.login('tamu');
         const p = await b.open(`${other.base}/1`);
         assert.equal(p.statusCode, 200);
         assert.deepEqual([...p.body.matchAll(/data-tab="([a-z])"/g)].map(m => m[1]), ['c'], 'a: condition, b: authorization');
         assert.doesNotMatch(p.body, /id="kosong"/);
         assert.doesNotMatch(p.body, /<p>[abde]<\/p>/);
         const nav = /<nav class="r-jump"[^>]*>([\s\S]*?)<\/nav>/.exec(p.body)![1];
         assert.deepEqual([...nav.matchAll(/href="#([a-z])"/g)].map(m => m[1]), ['f']);
      } finally {
         await other.close();
      }
   });

   test('dynamic content: binds and v(), escaping with rpx_rt.esc, empty text, errors, workspace role', async () => {
      const other = await setup(page(`      - static_id: isi
        type: static
        items: [ { name: P1_NAMA, type: text, label: Nama, default: "<b>Ñoño</b> & 'kutip'" } ]
      - static_id: sapa
        type: dynamic_content
        source:
          plpgsql: |
            return '<p class="sapa">Halo ' || rpx_rt.esc(:P1_NAMA) || ' / ' || rpx_rt.esc(rpx_rt.v('P1_NAMA'))
                || ' dari ' || rpx_rt.esc(rpx_rt.app_user()) || '</p>';
      - { static_id: kosong, title: Kosong, type: dynamic_content, empty_text: Belum ada isi., source: { plpgsql: "return null;" } }
      - { static_id: rusak, type: dynamic_content, source: { plpgsql: "begin raise exception 'Coba gagal.'; end;" } }
      - { static_id: rahasia, type: dynamic_content, source: { plpgsql: "return (select count(*)::text from rpx.sessions);" } }`));
      try {
         const b = new Browser(other);
         await b.login();
         const p = await b.open(`${other.base}/1`);
         assert.equal(p.statusCode, 200);
         const esc = '&lt;b&gt;Ñoño&lt;/b&gt; &amp; &#39;kutip&#39;';
         assert.ok(p.body.includes(`<p class="sapa">Halo ${esc} / ${esc} dari iwan</p>`), p.body.slice(p.body.indexOf('id="sapa"'), p.body.indexOf('id="sapa"') + 400));
         assert.match(p.body, /<p class="r-region__empty">Belum ada isi.<\/p>/);
         assert.match(p.body, /Isi region gagal dimuat.[\s\S]*Coba gagal./);
         assert.match(p.body, /id="rahasia"[\s\S]*?Isi region gagal dimuat.[\s\S]*?permission denied/, 'runs as the workspace role');
         // a failing region does not take the others down
         assert.match(p.body, /<p class="sapa">/);
      } finally {
         await other.close();
      }
   });
});
