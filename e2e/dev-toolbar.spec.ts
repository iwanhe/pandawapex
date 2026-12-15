import { join } from 'node:path';
import { axe, expect, login, test, APP } from './fixtures.ts';
import { E2E } from './env.ts';
import type { Page } from '@playwright/test';

// Setelah checkpoint 4: developer toolbar on runtime pages (for a developer of the workspace signed in to the builder in
// the same browser), session state viewer, debug switch, and the debug log in the builder.
const SHOTS = join(import.meta.dirname, '../replica/clone-screens');

async function devLogin(page: Page) {
   await page.goto('/builder/login');
   await page.getByLabel('Workspace').fill(E2E.ws);
   await page.getByLabel('Nama pengguna').fill('admin');
   await page.getByLabel('Kata sandi').fill(E2E.password);
   await page.getByRole('button', { name: 'Masuk', exact: true }).click();
   await expect(page.getByRole('heading', { name: `Workspace ${E2E.ws}`, level: 1 })).toBeVisible();
}

test('DT-H1 toolbar: designer link, session state, debug on, debug log; keyboard and axe', async ({ page }, info) => {
   await devLogin(page);
   await login(page);
   const bar = page.getByRole('complementary', { name: 'Toolbar developer' });
   await expect(bar).toBeVisible();
   await expect(bar.getByRole('link', { name: 'Ubah halaman 1' })).toHaveAttribute('href', '/builder/apps/emp/pages/1');
   // the toolbar does not cover the last content of the page
   const last = page.locator('.r-main > *').last();
   const barBox = (await bar.boundingBox())!;
   await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
   expect((await last.boundingBox())!.y + (await last.boundingBox())!.height).toBeLessThanOrEqual((await bar.boundingBox())!.y + 1);
   expect(barBox.height).toBeLessThan(info.project.name === 'mobile' ? 140 : 60);
   expect(await axe(page)).toEqual([]);
   await page.screenshot({ path: join(SHOTS, `DT-toolbar-${info.project.name === 'mobile' ? 390 : 1440}.png`) });

   // Session: the page's items, reached with the keyboard
   await bar.getByRole('link', { name: 'Session' }).focus();
   await page.keyboard.press('Enter');
   await expect(page.getByRole('heading', { name: 'Session state', level: 1 })).toBeVisible();
   await expect(page.getByRole('heading', { name: 'Item halaman 1', level: 2 })).toBeVisible();
   expect(await axe(page)).toEqual([]);
   await page.getByRole('link', { name: 'Kembali ke halaman 1' }).click();

   // Debug on, open a page, see it in the builder log
   await bar.getByRole('button', { name: 'Debug: mati' }).click();
   await expect(bar.getByRole('button', { name: 'Debug: nyala' })).toHaveAttribute('aria-pressed', 'true');
   await page.goto(`${APP}/5`);
   await page.getByRole('complementary', { name: 'Toolbar developer' }).getByRole('link', { name: 'Lihat debug' }).click();
   await expect(page.getByRole('heading', { name: 'Log debug', level: 1 })).toBeVisible();
   await page.locator('a.r-cell-link').first().click();
   await expect(page.getByRole('heading', { name: 'Debug halaman 5', level: 1 })).toBeVisible();
   await expect(page.getByText(/region .* ditampilkan|ditampilkan \(/).first()).toBeVisible();
   expect(await axe(page)).toEqual([]);
   await page.screenshot({ path: join(SHOTS, `DT-debug-${info.project.name === 'mobile' ? 390 : 1440}.png`), fullPage: true });

   // switch it off again for the other tests of this session
   await page.goto(`${APP}/1`);
   await page.getByRole('complementary', { name: 'Toolbar developer' }).getByRole('button', { name: 'Debug: nyala' }).click();
   await expect(page.getByRole('button', { name: 'Debug: mati' })).toBeVisible();
});

test('DT-N1 no toolbar for an application user who is not signed in to the builder', async ({ page }) => {
   await login(page);
   await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
   await expect(page.getByRole('complementary', { name: 'Toolbar developer' })).toHaveCount(0);
});
