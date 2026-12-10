// A1 sesi 1: list, content row and cards regions on emp page 5 (Ringkasan), desktop 1440 and mobile 390.
import { join } from 'node:path';
import { test, expect, login, axe, APP, dialogFrame } from './fixtures.ts';
import { E2E } from './env.ts';

const SHOTS = join(import.meta.dirname, '../replica/clone-screens');
const shot = (page: import('@playwright/test').Page, id: string) =>
   page.screenshot({ path: join(SHOTS, `${id}-${test.info().project.name === 'mobile' ? 390 : 1440}.png`), fullPage: true });

test.describe('A1 list, content row, cards', () => {
   test('R-H1 Ringkasan: cards per departemen, newest employees, shortcuts; axe clean; nothing wider than the screen', async ({ page, db }) => {
      await login(page, E2E.user, E2E.password, `${APP}/5`);
      await expect(page.getByRole('heading', { level: 1, name: 'Ringkasan' })).toBeVisible();
      const cards = page.getByRole('list', { name: 'Departemen' });
      // other specs share the database and may add departemen: compare with it
      const n = (await db.query(`select count(*)::int n from ${E2E.schema}.departemen`)).rows[0].n;
      await expect(cards.getByRole('listitem')).toHaveCount(Math.min(n, 15));
      await expect(cards.getByRole('heading', { level: 3, name: 'Produksi' })).toBeVisible();
      await expect(page.getByRole('list', { name: 'Karyawan terbaru' }).getByRole('listitem')).toHaveCount(5);
      await expect(page.getByRole('list', { name: 'Pintasan' }).getByRole('link')).toHaveCount(4);
      expect(await axe(page)).toEqual([]);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, 'no horizontal scroll').toBeLessThanOrEqual(0);
      // card grid: three columns on a wide screen, one on a phone
      const cols = await cards.evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').length);
      expect(cols).toBe(test.info().project.name === 'mobile' ? 1 : 3);
      // BUG-012: col_span 7 + 5 side by side share the row 7:5 (every span 1-12 has a width, not only 3/4/6/8/9/12)
      if (test.info().project.name !== 'mobile') {
         const w = async (name: string) => (await page.getByRole('region', { name }).boundingBox())!.width;
         const [left, right] = [await w('Karyawan terbaru'), await w('Pintasan')];
         expect(left / right).toBeGreaterThan(1.2);
         expect(left / right).toBeLessThan(1.6);
         expect(left + right).toBeGreaterThan(900);
      }
      await shot(page, 'A1-ringkasan');
   });

   test('R-H2 a content row opens the employee form in the dialog, by keyboard; Esc closes it', async ({ page }) => {
      await login(page, E2E.user, E2E.password, `${APP}/5`);
      const rows = page.getByRole('list', { name: 'Karyawan terbaru' });
      const first = rows.getByRole('link').first();
      const name = (await first.textContent())!.trim();
      await first.focus();
      await expect(first).toBeFocused();
      await page.keyboard.press('Enter');
      const form = await dialogFrame(page);
      await expect(form.getByLabel('Nama lengkap')).toHaveValue(name);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toBeHidden();
      await expect(page).toHaveURL(`${APP}/5`);
   });

   test('R-H3 the whole card row area is clickable (stretched link) and a list row navigates', async ({ page }) => {
      await login(page, E2E.user, E2E.password, `${APP}/5`);
      // click the right side of the first content row, not the title text
      const row = page.getByRole('list', { name: 'Karyawan terbaru' }).getByRole('listitem').first();
      await row.scrollIntoViewIfNeeded();   // other specs add departemen: on a phone the row may start below the fold
      const box = (await row.boundingBox())!;
      const at = { x: box.x + box.width - 8, y: box.y + box.height / 2 };
      // the point belongs to the title link (its ::after covers the row), not to the text under it
      expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('a')?.className, at)).toBe('r-stretch');
      await page.mouse.click(at.x, at.y);
      await expect(page.getByRole('dialog')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toBeHidden();
      await page.getByRole('list', { name: 'Pintasan' }).getByRole('link', { name: /Tentang aplikasi/ }).click();
      await expect(page).toHaveURL(`${APP}/3`);
   });

   test('R-N1 a user without SDM: rows without links, closed shortcuts gone', async ({ page }) => {
      await login(page, E2E.user2, E2E.password, `${APP}/5`);
      await expect(page.getByRole('list', { name: 'Karyawan terbaru' }).getByRole('link')).toHaveCount(0);
      await expect(page.getByRole('list', { name: 'Pintasan' }).getByRole('link')).toHaveText([/Daftar karyawan/, /Tentang aplikasi/]);
      expect(await axe(page)).toEqual([]);
   });
});

// A1 sesi 2: region selector (tabs on page 5, jump links on page 3) and dynamic content.
test.describe('A1 region selector and dynamic content', () => {
   test('R-H4 tabs: one panel at a time, arrow keys and Home/End, the choice survives a reload; axe clean', async ({ page }) => {
      await login(page, E2E.user, E2E.password, `${APP}/5`);
      const tabs = page.getByRole('tablist', { name: 'Rincian' });
      await expect(tabs.getByRole('tab')).toHaveText(['Per jabatan', 'Masa kerja terlama']);
      // a fresh browser context: nothing remembered yet, the first tab is open
      const first = tabs.getByRole('tab', { name: 'Per jabatan' });
      const second = tabs.getByRole('tab', { name: 'Masa kerja terlama' });
      await expect(first).toHaveAttribute('aria-selected', 'true');
      await expect(page.getByRole('tabpanel', { name: 'Per jabatan' }).getByRole('columnheader', { name: 'Jabatan' })).toBeVisible();
      await expect(page.getByRole('tabpanel', { name: 'Masa kerja terlama' })).toBeHidden();
      expect(await axe(page)).toEqual([]);
      // keyboard: the selected tab is the one tab stop; arrows move and select, Home/End jump
      await first.focus();
      await page.keyboard.press('ArrowRight');
      await expect(second).toBeFocused();
      await expect(second).toHaveAttribute('aria-selected', 'true');
      const panel = page.getByRole('tabpanel', { name: 'Masa kerja terlama' });
      await expect(panel.getByRole('listitem')).toHaveCount(5);
      await expect(page.getByRole('tabpanel', { name: 'Per jabatan' })).toBeHidden();
      await page.keyboard.press('Home');
      await expect(first).toBeFocused();
      await page.keyboard.press('End');
      await expect(second).toHaveAttribute('aria-selected', 'true');
      await page.keyboard.press('ArrowRight');   // wraps around
      await expect(first).toHaveAttribute('aria-selected', 'true');
      await second.click();
      expect(await axe(page)).toEqual([]);
      await page.reload();
      await expect(page.getByRole('tab', { name: 'Masa kerja terlama' })).toHaveAttribute('aria-selected', 'true');
      await expect(page).toHaveURL(`${APP}/5`, { message: 'choosing a tab does not change the address' });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, 'no horizontal scroll').toBeLessThanOrEqual(0);
      await page.getByRole('tablist', { name: 'Rincian' }).scrollIntoViewIfNeeded();
      await shot(page, 'A1-tabs');
   });

   test('R-H5 an address pointing at a region opens its tab; a saved dialog keeps the chosen tab', async ({ page }) => {
      await login(page, E2E.user, E2E.password, `${APP}/5`);
      await page.goto(`${APP}/5#sorotan`);
      await page.reload();   // same document + new hash is not a load: reload to open it fresh from the address
      await expect(page.getByRole('tab', { name: 'Masa kerja terlama' })).toHaveAttribute('aria-selected', 'true');
      await page.getByRole('tab', { name: 'Per jabatan' }).click();
      // the page content is refreshed after a dialog saves: the tab stays where it was
      await page.getByRole('list', { name: 'Karyawan terbaru' }).getByRole('link').first().click();
      const form = await dialogFrame(page);
      await form.getByRole('button', { name: 'Simpan' }).click();
      await expect(page.getByRole('dialog')).toBeHidden();
      await expect(page.getByRole('status').filter({ hasText: 'tersimpan' })).toBeVisible();
      await expect(page.getByRole('tab', { name: 'Per jabatan' })).toHaveAttribute('aria-selected', 'true');
      await expect(page.getByRole('tabpanel', { name: 'Per jabatan' })).toBeVisible();
   });

   test('R-H6 jump links on page 3 go to regions that stay in place', async ({ page }) => {
      await login(page, E2E.user, E2E.password, `${APP}/3`);
      const nav = page.getByRole('navigation', { name: 'Isi halaman' });
      await expect(nav.getByRole('link')).toHaveText(['Tentang', 'Cara memakai', 'Bantuan']);
      for (const name of ['Tentang', 'Cara memakai', 'Bantuan']) await expect(page.getByRole('region', { name })).toBeVisible();
      await nav.getByRole('link', { name: 'Bantuan' }).click();
      await expect(page).toHaveURL(`${APP}/3#bantuan`);
      await expect(page.getByRole('region', { name: 'Bantuan' })).toBeInViewport();
      expect(await axe(page)).toEqual([]);
   });

   test('R-H7 without JavaScript every tab panel is shown and the tab links jump to them', async ({ browser }) => {
      const ctx = await browser.newContext({ javaScriptEnabled: false, baseURL: test.info().project.use.baseURL });
      const page = await ctx.newPage();
      await login(page, E2E.user, E2E.password, `${APP}/5`);
      await expect(page.getByRole('tab')).toHaveCount(0);
      const links = page.getByRole('navigation', { name: 'Rincian' }).getByRole('link');
      await expect(links).toHaveText(['Per jabatan', 'Masa kerja terlama']);
      await expect(page.locator('#per_jabatan')).toBeVisible();
      await expect(page.locator('#sorotan')).toBeVisible();
      await links.nth(1).click();
      await expect(page).toHaveURL(`${APP}/5#sorotan`);
      await ctx.close();
   });
});
