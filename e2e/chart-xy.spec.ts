// Paket C: line, area and stacked bar charts (emp page 12, Grafik karyawan), desktop 1440 and mobile 390.
import { join } from 'node:path';
import { test, expect, login, axe, APP } from './fixtures.ts';
import { E2E } from './env.ts';

const SHOTS = join(import.meta.dirname, '../replica/clone-screens');
const shot = (page: import('@playwright/test').Page, id: string) =>
   page.screenshot({ path: join(SHOTS, `${id}-${test.info().project.name === 'mobile' ? 390 : 1440}.png`), fullPage: true });

test('CHART-H1 three charts: named for screen readers, hover tints the year, the table opens by keyboard; axe clean', async ({ page }) => {
   await login(page, E2E.user, E2E.password, `${APP}/12`);
   await expect(page.getByRole('heading', { level: 1, name: 'Grafik karyawan' })).toBeVisible();
   const line = page.getByRole('img', { name: /^Grafik garis Karyawan masuk per tahun: 2 seri/ });
   const area = page.getByRole('img', { name: /^Grafik area Total gaji bulanan per tahun: 1 seri/ });
   const bars = page.getByRole('img', { name: /^Grafik batang bertumpuk Karyawan aktif per departemen menurut tahun masuk: 3 seri/ });
   for (const c of [line, area, bars]) await expect(c).toBeVisible();
   expect(await axe(page)).toEqual([]);

   // the plot fills the region's width and keeps its height; lines stay 2px however wide it is stretched
   const box = (await line.boundingBox())!;
   expect(box.height).toBeCloseTo(200, 0);
   expect(box.width).toBeGreaterThan(200);
   const stroke = await line.locator('.r-chart-line').first().evaluate(el => getComputedStyle(el).strokeWidth);
   expect(stroke).toBe('2px');

   // hover: the band under the pointer tints, its title lists every series
   const band = line.locator('.r-chart-hit').nth(7);
   await expect(band.locator('title')).toHaveText('2019: Masuk tahun itu 1, Total sampai tahun itu 4');
   const before = await band.evaluate(el => getComputedStyle(el).fill);
   await band.hover();
   await expect.poll(() => band.evaluate(el => getComputedStyle(el).fill)).not.toBe(before);

   // the numbers by keyboard: the "show as table" toggle of the stacked bar
   const region = page.getByRole('region', { name: 'Karyawan aktif per departemen menurut tahun masuk' });
   const toggle = region.getByText('Tampilkan sebagai tabel');
   await toggle.focus();
   await page.keyboard.press('Enter');
   await expect(region.getByRole('columnheader', { name: 'Total' })).toBeVisible();
   await expect(region.getByRole('row', { name: /^Produksi/ })).toBeVisible();

   const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
   expect(overflow, 'no horizontal scroll').toBeLessThanOrEqual(0);
   expect(await axe(page)).toEqual([]);
   await page.mouse.move(0, 0);
   await page.evaluate(() => window.scrollTo(0, 0));
   await shot(page, 'CHART-xy');
});
