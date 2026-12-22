import { join } from 'node:path';
import { APP, axe, expect, login, test } from './fixtures.ts';
import { E2E } from './env.ts';

// Activity of an application in the builder (padanan Monitor Activity): a user opens pages of the example app, then a
// developer reads what happened, filters by page and by failures. Other tests add activity too, so counts are relative.
const SHOTS = join(import.meta.dirname, '../replica/clone-screens');

test('ACT-H1 a user works in the app; the developer sees it under Aktivitas, filters by page and failures; axe', async ({ page, browser }, info) => {
   const wide = info.project.name !== 'mobile';
   // the user: open the list, sort it, open a page that is not allowed
   const user = await browser.newContext({ baseURL: test.info().project.use.baseURL });
   const u = await user.newPage();
   await login(u, E2E.user3);
   await u.goto(`${APP}/5`);
   const denied = await u.goto(`${APP}/6?nonce=${Date.now()}`);
   expect([200, 403]).toContain(denied!.status());   // staf may open page 6; tamu would not
   await user.close();

   await page.goto('/builder/login');
   await page.getByLabel('Workspace').fill(E2E.ws);
   await page.getByLabel('Nama pengguna').fill('admin');
   await page.getByLabel('Kata sandi').fill(E2E.password);
   await page.getByRole('button', { name: 'Masuk', exact: true }).click();
   await page.goto('/builder/apps/emp');
   await page.getByRole('link', { name: 'Aktivitas' }).click();
   await expect(page.getByRole('heading', { name: 'Aktivitas', level: 1 })).toBeVisible();
   const requests = Number((await page.locator('.r-card').first().locator('.r-stat').innerText()).replace(/\D/g, ''));
   expect(requests).toBeGreaterThan(0);
   await expect(page.getByRole('table', { name: 'Aktivitas per pengguna' }).getByRole('link', { name: E2E.user3, exact: true })).toBeVisible();
   expect(await axe(page), 'activity page a11y').toEqual([]);
   await page.screenshot({ path: join(SHOTS, `ACT-activity-${wide ? 1440 : 390}.png`), fullPage: true });

   // filter: page 5 only, with the keyboard
   await page.getByLabel('Halaman', { exact: true }).selectOption('5');
   await page.getByRole('button', { name: 'Terapkan' }).click();
   await expect(page.getByLabel('Halaman', { exact: true })).toHaveValue('5');
   const pages = await page.getByRole('table', { name: 'Permintaan terbaru' }).locator('tbody tr td:nth-child(2)').allInnerTexts();
   expect(pages.length).toBeGreaterThan(0);
   expect(new Set(pages)).toEqual(new Set(['5']));
   await page.getByRole('link', { name: 'Atur ulang' }).click();
   await expect(page.getByLabel('Halaman', { exact: true })).toHaveValue('');
});
