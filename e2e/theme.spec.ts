import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { APP, axe, expect, login, test } from './fixtures.ts';
import { E2E } from './env.ts';

// Paket B: theme per application. The builder's Tampilan page previews the theme as it is typed and saves it into the
// spec; the application then uses it (main color, dark mode, logo). The emp example follows the device (mode: auto).
const SHOTS = join(import.meta.dirname, '../replica/clone-screens');
const bg = (page: Page, sel: string) => page.locator(sel).first().evaluate(el => getComputedStyle(el).backgroundColor);

async function builder(page: Page) {
   await page.goto('/builder/login');
   await page.getByLabel('Workspace').fill(E2E.ws);
   await page.getByLabel('Nama pengguna').fill('admin');
   await page.getByLabel('Kata sandi').fill(E2E.password);
   await page.getByRole('button', { name: 'Masuk', exact: true }).click();
   await page.goto('/builder/apps/emp');
   await page.getByRole('link', { name: 'Tampilan' }).click();
   await expect(page.getByRole('heading', { name: 'Tampilan', level: 1 })).toBeVisible();
}

test('THEME-H1 builder: the preview follows the form; saved, the application is purple and dark; axe', async ({ page }, info) => {
   const wide = info.project.name !== 'mobile';
   await builder(page);
   const accent = page.getByRole('textbox', { name: 'Warna utama', exact: true });
   await expect(accent).toHaveValue('#0f766e');
   await accent.fill('#7c3aed');
   await expect(page.locator('#theme-preview-css')).toHaveAttribute('href', /accent=%237c3aed/);
   await expect.poll(() => bg(page, '.r-theme-preview .r-btn--primary')).toBe('rgb(124, 58, 237)');
   await expect(page.locator('#theme-report')).toContainText('Warna utama di atas latar putih');

   // mode with the keyboard: Gelap; the preview turns dark
   await page.locator('input[name="mode"][value="light"]').focus();
   await page.keyboard.press('ArrowRight');
   await expect(page.locator('input[name="mode"][value="dark"]')).toBeChecked();
   await expect.poll(() => bg(page, '.r-theme-preview .r-region')).toBe('rgb(23, 28, 35)');
   expect(await axe(page), 'theme page a11y').toEqual([]);
   await page.screenshot({ path: join(SHOTS, `THEME-builder-${wide ? 1440 : 390}.png`), fullPage: true });

   await page.locator('.r-region__footer').getByRole('button', { name: 'Simpan', exact: true }).click();
   await expect(page.getByRole('status').filter({ hasText: 'Tampilan disimpan' })).toBeVisible();

   try {
      await login(page);
      await expect(page.locator('.r-header__logo')).toBeVisible();
      expect(await bg(page, '.r-region')).toBe('rgb(23, 28, 35)');
      expect(await page.locator('.r-btn--primary').first().evaluate(el => getComputedStyle(el).backgroundColor)).not.toBe('rgb(36, 86, 196)');
      expect(await axe(page), 'dark application a11y').toEqual([]);
      await page.screenshot({ path: join(SHOTS, `THEME-app-dark-${wide ? 1440 : 390}.png`), fullPage: true });
   } finally {
      // back to the example's own theme for the other tests
      await page.goto('/builder/apps/emp/theme');
      await page.getByRole('textbox', { name: 'Warna utama', exact: true }).fill('#0f766e');
      await page.locator('input[name="mode"][value="auto"]').check();
      await page.locator('.r-region__footer').getByRole('button', { name: 'Simpan', exact: true }).click();
      await expect(page.getByRole('status').filter({ hasText: 'Tampilan disimpan' })).toBeVisible();
   }
});

test('THEME-H2 mode auto follows the device: light, then dark; both pass axe', async ({ page }, info) => {
   const wide = info.project.name !== 'mobile';
   await page.emulateMedia({ colorScheme: 'light' });
   await login(page, E2E.user, E2E.password, `${APP}/1`);
   expect(await bg(page, '.r-region')).toBe('rgb(255, 255, 255)');
   expect(await bg(page, '.r-btn--primary')).toBe('rgb(15, 118, 110)');
   await page.emulateMedia({ colorScheme: 'dark' });
   expect(await bg(page, '.r-region')).toBe('rgb(23, 28, 35)');
   expect(await axe(page), 'auto, dark a11y').toEqual([]);
   await page.screenshot({ path: join(SHOTS, `THEME-auto-dark-${wide ? 1440 : 390}.png`), fullPage: true });
});
