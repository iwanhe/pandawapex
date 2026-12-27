import { join } from 'node:path';
import { axe, expect, test } from './fixtures.ts';
import { E2E } from './env.ts';

// Alat developer PR 3: Bandingkan versi. A developer imports an application twice (the second time with changes),
// opens Bandingkan from the newest row of Riwayat impor, reads the summary and the changed lines, switches to all lines,
// and downloads the .diff. Each project uses its own alias, so the shared e2e database does not matter.
const SHOTS = join(import.meta.dirname, '../replica/clone-screens');

const spec = (alias: string, v2: boolean) => `# versi ${v2 ? 2 : 1}
app: ${alias}
name: Uji bandingkan
parsing_schema: ${E2E.schema}
pages:
  - page: 1
    name: Beranda
    regions:
      - static_id: info
        title: ${v2 ? 'Informasi' : 'Info'}
        type: static
        source: { html: "<p>Selamat datang.</p>" }
      - static_id: saring
        title: Saringan
        type: static
        items:
          - { name: P1_NAMA, type: text, label: Nama }
${v2 ? '          - { name: P1_KOTA, type: text, label: Kota }\n' : ''}${v2 ? `  - page: 2
    name: Laporan
    regions:
      - { static_id: teks, title: Laporan, type: static, source: { html: "<p>Segera.</p>" } }
` : ''}`;

test('VD-H1 compare two imports: summary, changed lines, all lines, .diff download; axe', async ({ page }, info) => {
   test.slow();
   const wide = info.project.name !== 'mobile';
   const alias = `vd-${info.project.name}-${Date.now().toString(36)}`;
   await page.goto('/builder/login');
   await page.getByLabel('Workspace').fill(E2E.ws);
   await page.getByLabel('Nama pengguna').fill('admin');
   await page.getByLabel('Kata sandi').fill(E2E.password);
   await page.getByRole('button', { name: 'Masuk', exact: true }).click();

   for (const v2 of [false, true]) {
      await page.goto('/builder/apps/import');
      await page.getByLabel('Isi spec').fill(spec(alias, v2));
      if (v2) await page.getByLabel('Ganti aplikasi bila alias sudah ada').check();
      await page.getByRole('button', { name: 'Impor' }).click();
      await expect(page.getByRole('heading', { name: 'Uji bandingkan', level: 1 })).toBeVisible();
   }

   // Bandingkan on the newest row compares it with the one before
   const history = page.getByRole('table', { name: 'Riwayat impor' });
   await history.getByRole('link', { name: /^Bandingkan versi .* dengan versi sebelumnya$/ }).click();
   await expect(page.getByRole('heading', { name: 'Bandingkan versi', level: 1 })).toBeVisible();
   const summary = page.getByRole('region', { name: 'Ringkasan perubahan' });
   await expect(summary.getByRole('status')).toHaveText(/\+\d+ baris ditambah, −\d+ baris dihapus\./);
   await expect(summary.getByRole('listitem').filter({ hasText: 'Halaman 2 · Laporan' })).toContainText('Ditambah');
   await expect(summary.getByRole('listitem').filter({ hasText: 'Item P1_KOTA' })).toContainText('Ditambah');
   await expect(summary.getByRole('listitem').filter({ hasText: 'Region info' })).toContainText(/Diubah[\s\S]*\(title\)/);
   const diff = page.getByRole('table', { name: /^Perbedaan baris/ });
   await expect(diff.getByRole('row').filter({ hasText: 'title: Informasi' })).toHaveClass(/r-diff__line--add/);
   await expect(diff.getByRole('row').filter({ hasText: 'title: Info' }).first()).toHaveClass(/r-diff__line--del/);
   expect(await axe(page), 'Bandingkan versi a11y').toEqual([]);
   const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
   expect(overflow, 'no horizontal scroll of the page').toBeLessThanOrEqual(0);
   await page.screenshot({ path: join(SHOTS, `VD-diff-${wide ? 1440 : 390}.png`), fullPage: true });

   // the raw text also shows the changed comment line; all lines
   await page.getByLabel('Bandingkan', { exact: true }).selectOption('raw');
   await page.getByLabel('Baris yang ditampilkan').selectOption('all');
   await page.getByRole('button', { name: 'Bandingkan', exact: true }).click();
   await expect(diff.getByRole('row').filter({ hasText: '# versi 2' })).toHaveClass(/r-diff__line--add/);
   await expect(diff.getByRole('row').filter({ hasText: 'parsing_schema' })).toHaveClass('r-diff__line');

   // download
   const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Unduh .diff' }).click()]);
   expect(dl.suggestedFilename()).toMatch(new RegExp(`^${alias}-\\d{14}-\\d{14}\\.diff$`));

   // swap: the older version as "new" gets a warning
   await page.getByRole('link', { name: 'Tukar' }).click();
   await expect(page.getByRole('status').filter({ hasText: 'Versi baru lebih tua dari versi lama' })).toBeVisible();
});
