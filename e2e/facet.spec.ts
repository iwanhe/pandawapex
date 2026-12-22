import { join } from 'node:path';
import { APP, axe, expect, login, test } from './fixtures.ts';
import { E2E } from './env.ts';

// Faceted search, page 8 of the example app: facets on the left filter the interactive report on the right.
// Facet values live in the user's session; each test starts from "Hapus semua". Other tests may add karyawan,
// so counts are compared with what the page itself says.
const SHOTS = join(import.meta.dirname, '../replica/clone-screens');
const total = async (page: import('@playwright/test').Page) => Number((await page.locator('[data-facets-status]').innerText()).replace(/\D/g, ''));

test('FS-H1 tick values with the keyboard, the report and the counts follow without a reload; typed range; clear all; axe', async ({ page }, info) => {
   const wide = info.project.name !== 'mobile';
   await login(page, E2E.user3, E2E.password, `${APP}/8`);
   await page.goto(`${APP}/8?saring__clear=*`);
   const facets = page.locator('section#saring');
   const table = page.getByRole('table', { name: 'Karyawan' });
   const all = await total(page);
   expect(all).toBeGreaterThanOrEqual(7);
   expect(await axe(page), 'faceted search a11y').toEqual([]);

   // the page must not reload: a marker on window survives only an in-place update
   await page.evaluate(() => { (window as unknown as { marker: number }).marker = 1; });
   const keu = facets.getByRole('group', { name: 'Departemen' }).getByRole('checkbox', { name: /^Keuangan/ });
   await keu.focus();
   await page.keyboard.press('Space');
   await expect(page.locator('[data-facets-status]')).not.toHaveText(`${all} hasil`);
   await expect(facets.getByRole('group', { name: 'Departemen' }).getByRole('checkbox', { name: /^Keuangan/ })).toBeChecked();
   await expect(facets.getByRole('group', { name: 'Departemen' }).getByRole('checkbox', { name: /^Keuangan/ })).toBeFocused();
   const keuCount = await total(page);
   expect(keuCount).toBeGreaterThanOrEqual(2);
   await expect(table.locator('tbody tr')).toHaveCount(Math.min(keuCount, 10));
   for (const cell of await table.locator('tbody tr td:nth-child(4)').allInnerTexts()) expect(cell).toBe('Keuangan');
   expect(await page.evaluate(() => (window as unknown as { marker?: number }).marker)).toBe(1);
   expect(await axe(page), 'facet chosen a11y').toEqual([]);
   await page.screenshot({ path: join(SHOTS, `FS-facets-${wide ? 1440 : 390}.png`), fullPage: true });

   // typed salary range, applied with Enter; both ends are included
   const gaji = facets.getByRole('group', { name: 'Gaji (Rp)' });
   await gaji.getByLabel('Dari').fill('9.700.000');
   await gaji.getByLabel('Sampai').fill('9.700.000');
   await gaji.getByLabel('Sampai').press('Enter');
   await expect(table.getByRole('cell', { name: 'Rina Kartikasari' })).toBeVisible();
   await expect(page.locator('[data-facets-status]')).toHaveText('1 hasil');
   await expect(gaji.getByLabel('Dari')).toHaveValue('9.700.000');

   // a fixed range clears the typed one; then clear everything
   await gaji.getByRole('radio', { name: /^7–10 juta/ }).check();
   await expect(gaji.getByLabel('Dari')).toHaveValue('');
   await expect(gaji.getByRole('radio', { name: /^7–10 juta/ })).toBeChecked();
   await facets.getByRole('link', { name: 'Hapus semua' }).click();
   await expect(page.locator('[data-facets-status]')).toHaveText(`${all} hasil`);
   await expect(facets.locator('input:checked')).toHaveCount(0);
   expect(await page.evaluate(() => (window as unknown as { marker?: number }).marker)).toBe(1);
});

test('FS-N1 without JavaScript: Terapkan applies the facets; a wrong date is refused with the reason', async ({ browser }) => {
   const ctx = await browser.newContext({ javaScriptEnabled: false, baseURL: test.info().project.use.baseURL });
   const page = await ctx.newPage();
   try {
      await login(page, E2E.user3, E2E.password, `${APP}/8`);
      await page.goto(`${APP}/8?saring__clear=*`);
      const facets = page.locator('section#saring');
      await facets.getByRole('searchbox', { name: 'Cari nama atau jabatan' }).fill('kasir-tidak-ada');
      await facets.getByRole('button', { name: 'Terapkan' }).click();
      await expect(page.locator('[data-facets-status]')).toHaveText('0 hasil');
      await facets.getByRole('searchbox', { name: 'Cari nama atau jabatan' }).fill('');
      await facets.getByRole('group', { name: 'Tanggal masuk' }).getByLabel('Dari').fill('31-02-2020');
      await facets.getByRole('button', { name: 'Terapkan' }).click();
      await expect(page.getByText('Tanggal masuk: 31-02-2020 bukan tanggal (HH-BB-TTTT).')).toBeVisible();
      await page.goto(`${APP}/8?saring__clear=*`);
   } finally {
      await ctx.close();
   }
});
