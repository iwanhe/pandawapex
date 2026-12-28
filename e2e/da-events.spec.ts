import { axe, expect, login, test } from './fixtures.ts';
import { E2E } from './env.ts';

// Dynamic action events and the application's JavaScript file (e2e/da2-app.yaml): item gets / loses focus, a custom
// event raised by an action and by rpx.trigger, after a region refresh, after a dialog closed by saving, and
// execute_javascript calling functions registered with rpx.define (also: a function that throws, one that stops).

const APP2 = `/r/${E2E.ws}/da2`;

test.describe('DA events and JavaScript', () => {
   test('DAJ-H1 focus and blur, a JavaScript function, then a custom event', async ({ page }) => {
      await login(page, E2E.user, E2E.password, `${APP2}/1`);
      const kode = page.getByLabel('Kode');
      await kode.focus();
      await expect(page.getByLabel('Fokus')).toHaveValue('masuk');
      await kode.fill('  ab-12 ');
      await page.keyboard.press('Tab');
      await expect(kode).toHaveValue('AB-12');                          // rapikan_kode (app.js)
      await expect(page.getByLabel('Fokus')).toHaveValue('keluar');
      await expect(page.getByLabel('Event')).toHaveValue('AB-12');      // kode-dirapikan, raised by trigger_event

      // change on two items runs a function that computes a third
      await page.getByLabel('Banyaknya').fill('3');
      await page.getByLabel('Harga').fill('2500');
      await page.getByLabel('Harga').blur();
      await expect(page.getByLabel('Total')).toHaveValue('7500');
      expect(await axe(page)).toEqual([]);
      await page.screenshot({ path: `replica/clone-screens/DAJ-events-${page.viewportSize()!.width >= 1000 ? 1440 : 390}.png`, fullPage: true });
   });

   test('DAJ-H2 a custom event from a button and from rpx.trigger with data', async ({ page }) => {
      await login(page, E2E.user, E2E.password, `${APP2}/1`);
      await page.getByRole('button', { name: 'Picu event' }).click();
      await expect(page.getByLabel('Event')).toHaveValue('tanpa data');
      await page.evaluate(() => (window as unknown as { rpx: { trigger: (n: string, d: unknown) => Promise<void> } }).rpx.trigger('dari-luar', { dari: 'kode lain' }));
      await expect(page.getByLabel('Event')).toHaveValue('dari kode lain');
   });

   test('DAJ-H3 after refresh runs each time the region is loaded again', async ({ page }) => {
      await login(page, E2E.user, E2E.password, `${APP2}/1`);
      await page.getByRole('button', { name: 'Muat ulang jumlah' }).click();
      await expect(page.getByLabel('Dimuat')).toHaveValue('1 jumlah');
      await page.getByRole('button', { name: 'Muat ulang jumlah' }).click();
      await expect(page.getByLabel('Dimuat')).toHaveValue('2 jumlah');
   });

   test('DAJ-H4 dialog closed: runs after the dialog is saved, not after it is cancelled', async ({ page }) => {
      await login(page, E2E.user, E2E.password, `${APP2}/1`);
      await page.getByRole('link', { name: 'Buka dialog' }).or(page.getByRole('button', { name: 'Buka dialog' })).click();
      const dlg = page.getByRole('dialog', { name: 'Dialog uji' });
      await expect(dlg).toBeVisible();
      await page.frameLocator('dialog iframe').getByLabel('Catatan').fill('x');
      await page.keyboard.press('Escape');
      await expect(dlg).toBeHidden();
      await expect(page.getByLabel('Status')).toHaveValue('');
      await page.getByRole('link', { name: 'Buka dialog' }).or(page.getByRole('button', { name: 'Buka dialog' })).click();
      await expect(dlg).toBeVisible();
      await page.frameLocator('dialog iframe').getByRole('button', { name: 'Simpan dan tutup' }).click();
      await expect(dlg).toBeHidden();
      await expect(page.getByLabel('Status')).toHaveValue('dialog ditutup');
   });

   test('DAJ-E1 a function that throws shows a message and stops; one that returns false stops quietly', async ({ page, guard }) => {
      guard.allow(/sengaja gagal/);
      await login(page, E2E.user, E2E.password, `${APP2}/1`);
      await page.getByRole('button', { name: 'Fungsi gagal' }).click();
      await expect(page.getByRole('alert')).toContainText('Fungsi JavaScript "lempar" gagal: sengaja gagal');
      await expect(page.getByLabel('Status')).toHaveValue('');
      await page.getByRole('button', { name: 'Fungsi async' }).click();
      await expect(page.getByLabel('Status')).toHaveValue('ditunggu');   // awaited; the next action did not run
      await expect(page.getByRole('alert')).toHaveCount(0);              // a successful call clears the message
   });

   test('DAJ-S1 the file comes from this server with the CSP unchanged', async ({ page }) => {
      await login(page, E2E.user, E2E.password, `${APP2}/1`);
      const src = await page.locator('script[src*="/app.js"]').getAttribute('src');
      expect(src).toMatch(new RegExp(`^${APP2}/app\\.js\\?v=[0-9a-f]{10}$`));
      const res = await page.request.get(src!);
      expect(res.headers()['content-type']).toContain('text/javascript');
      expect(res.headers()['cache-control']).toContain('immutable');
      const main = await page.request.get(`${APP2}/1`);
      expect(main.headers()['content-security-policy']).toContain("script-src 'self';");
   });
});
