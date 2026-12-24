// Paket C: row selection in a content row (emp page 11, Peserta pelatihan), desktop 1440 and mobile 390.
import { join } from 'node:path';
import { test, expect, login, axe, APP } from './fixtures.ts';
import { E2E } from './env.ts';

const SHOTS = join(import.meta.dirname, '../replica/clone-screens');
const shot = (page: import('@playwright/test').Page, id: string) =>
   page.screenshot({ path: join(SHOTS, `${id}-${test.info().project.name === 'mobile' ? 390 : 1440}.png`), fullPage: true });

test.describe('Paket C content row selection', () => {
   test('SEL-H1 select all, untick one, enroll by keyboard; the count follows; axe clean', async ({ page }) => {
      await login(page, E2E.user, E2E.password, `${APP}/11`);
      await expect(page.getByRole('heading', { level: 1, name: 'Peserta pelatihan' })).toBeVisible();
      const rows = page.getByRole('list', { name: 'Pilih peserta' });
      const boxes = rows.getByRole('checkbox');
      await expect(boxes).toHaveCount(5);
      const status = page.getByRole('status').filter({ hasText: /dipilih/ });
      await expect(status).toHaveText('Belum ada yang dipilih');
      expect(await axe(page)).toEqual([]);

      // "select all" appears with the script and ticks the rows of the shown page only
      const all = page.getByRole('checkbox', { name: 'Pilih semua di halaman ini' });
      await all.check();
      await expect(status).toHaveText('5 dipilih');
      // a box sits above the title link that covers the row: clicking it ticks, it does not open the row
      const first = boxes.first();
      await first.click();
      await expect(first).not.toBeChecked();
      await expect(status).toHaveText('4 dipilih');
      expect(await all.evaluate(el => (el as HTMLInputElement).indeterminate)).toBe(true);
      await expect(page).toHaveURL(`${APP}/11`);
      // keyboard: Space ticks it again
      await first.focus();
      await page.keyboard.press('Space');
      await expect(first).toBeChecked();
      await expect(status).toHaveText('5 dipilih');
      expect(await all.evaluate(el => (el as HTMLInputElement).indeterminate)).toBe(false);
      await expect(all).toBeChecked();
      // a ticked row gets a light background as well (the box itself is the main signal)
      const bg = await rows.getByRole('listitem').first().evaluate(el => getComputedStyle(el).backgroundColor);
      expect(bg).not.toBe('rgba(0, 0, 0, 0)');
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, 'no horizontal scroll').toBeLessThanOrEqual(0);
      await shot(page, 'SEL-pilih');

      // untick down to two, then enroll
      for (let i = 2; i < 5; i++) await boxes.nth(i).uncheck();
      await expect(status).toHaveText('2 dipilih');
      const picked = await Promise.all([0, 1].map(async i => (await rows.getByRole('listitem').nth(i).getByRole('heading', { level: 3 }).textContent())!.trim()));
      await page.getByRole('combobox', { name: 'Pelatihan' }).selectOption({ label: 'Komunikasi asertif' });
      await page.getByRole('button', { name: 'Daftarkan yang dipilih' }).click();
      await expect(page.getByText('Peserta pelatihan tercatat.')).toBeVisible();
      await expect(page.getByRole('status').filter({ hasText: /dipilih/ })).toHaveText('Belum ada yang dipilih');
      const done = page.getByRole('region', { name: 'Sudah terdaftar' });
      for (const n of picked) await expect(done.getByRole('row', { name: new RegExp(`Komunikasi asertif.*${n}`) })).toBeVisible();
   });

   test('SEL-N1 nothing ticked: the error says what to do, the training stays chosen', async ({ page }) => {
      await login(page, E2E.user, E2E.password, `${APP}/11`);
      await page.getByRole('combobox', { name: 'Pelatihan' }).selectOption({ label: 'Excel lanjutan' });
      await page.getByRole('button', { name: 'Daftarkan yang dipilih' }).click();
      await expect(page.getByText('Centang minimal satu karyawan di "Pilih peserta".')).toBeVisible();
      await expect(page.getByRole('combobox', { name: 'Pelatihan' })).toHaveValue('EXCEL');
      expect(await axe(page)).toEqual([]);
      await shot(page, 'SEL-kosong');
   });
});
