import { join } from 'node:path';
import { APP, axe, expect, login, test } from './fixtures.ts';
import { E2E } from './env.ts';

// Paket B: cards complete. emp page 10 shows employees as cards with a photo from a bytea column, a search box and
// action buttons per card. Other tests change employees, so this one looks for the seeded names with photos.
const SHOTS = join(import.meta.dirname, '../replica/clone-screens');

test('CARD-H1 photos load, search with the keyboard, an action opens the form for that card; axe', async ({ page }, info) => {
   const wide = info.project.name !== 'mobile';
   await login(page, E2E.user, E2E.password, `${APP}/10`);
   const region = page.locator('#direktori');
   await expect(region.getByRole('heading', { name: 'Direktori karyawan' })).toBeVisible();

   // search: type and press Enter; the result is announced (other tests add employees, so only the seeded ones are checked)
   const box = region.getByRole('searchbox', { name: 'Cari di Direktori karyawan' });
   await box.fill('gudang');
   await box.press('Enter');
   await expect(region.getByRole('status')).toHaveText('Hasil pencarian "gudang"');
   const titles = region.locator('.r-card__title');
   await expect(titles.filter({ hasText: 'Agus Prasetyo' })).toHaveCount(1);
   await expect(titles.filter({ hasText: 'Sri Wahyuni' })).toHaveCount(1);
   await expect(titles.filter({ hasText: 'Dewi Lestari' })).toHaveCount(0);

   // a seeded photo is a real image (decoded by the browser); a card without one shows an empty frame
   const sri = region.getByRole('img', { name: 'Foto Sri Wahyuni' });
   await sri.scrollIntoViewIfNeeded();
   await expect.poll(() => sri.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth)).toBe(160);
   await region.locator('.r-card__title').first().scrollIntoViewIfNeeded();
   expect(await axe(page), 'cards page a11y').toEqual([]);
   await page.screenshot({ path: join(SHOTS, `CARD-direktori-${wide ? 1440 : 390}.png`), fullPage: true });

   // the action of one card opens the form of that employee, as a dialog
   await region.getByRole('group', { name: 'Aksi Sri Wahyuni' }).getByRole('link', { name: 'Ubah' }).click();
   const dlg = page.getByRole('dialog', { name: 'Form karyawan' });
   await expect(dlg).toBeVisible();
   await expect(page.frameLocator('dialog[open] iframe').getByLabel('Nama lengkap')).toHaveValue('Sri Wahyuni');
   await page.keyboard.press('Escape');
   await expect(dlg).toBeHidden();

   await region.getByRole('link', { name: 'Atur ulang' }).click();
   await expect(region.getByRole('status')).toHaveCount(0);
   expect(await titles.count()).toBeGreaterThan(2);

   // nothing found: said so, with the way back
   await box.fill('tidak-ada-yang-begini');
   await box.press('Enter');
   await expect(region.getByText('Tidak ada yang cocok', { exact: true })).toBeVisible();
   await region.getByRole('link', { name: 'Atur ulang' }).click();
   await expect(titles.first()).toBeVisible();
});
