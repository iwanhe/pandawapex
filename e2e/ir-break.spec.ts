import { join } from 'node:path';
import { axe, expect, login, test } from './fixtures.ts';
import { E2E } from './env.ts';

// Control break and aggregates of an interactive report (APEX Actions > Control Break / Aggregate), page 1 of the
// example app. The settings live in the user's session, so nothing needs cleaning up afterwards.
const SHOTS = join(import.meta.dirname, '../replica/clone-screens');

test('IR-B1 group by Departemen, add Jumlah Gaji with the keyboard: headings, subtotals, total on the last page; axe', async ({ page }, info) => {
   const wide = info.project.name !== 'mobile';
   await login(page, E2E.user3);
   const table = page.getByRole('table', { name: 'Daftar karyawan' });
   const panel = page.locator('details.r-ir-filter').filter({ has: page.locator('summary', { hasText: 'Kelompok & total' }) });

   await panel.locator('summary').click();
   await panel.getByLabel('Kelompokkan per').selectOption({ label: 'Departemen' });
   await panel.getByRole('button', { name: 'Kelompokkan' }).click();
   await expect(table.getByRole('columnheader', { name: /^Departemen/ })).toHaveCount(0);
   await expect(table.locator('tr.r-table__break').first()).toContainText('Departemen: Gudang Bahan Baku');
   await expect(page.getByText('Kelompok: Departemen')).toBeVisible();

   // the aggregate is added with the keyboard only
   await panel.locator('summary').focus();
   await page.keyboard.press('Enter');
   const agg = panel.getByRole('group', { name: 'Tambah agregat' });
   await agg.getByLabel('Fungsi').focus();
   await agg.getByLabel('Fungsi').selectOption('sum');
   await agg.getByLabel('Hitung dari').selectOption({ label: 'Gaji (Rp)' });
   expect(await axe(page), 'group panel a11y').toEqual([]);
   await agg.getByRole('button', { name: 'Hitung' }).focus();
   await page.keyboard.press('Enter');
   await expect(table.locator('tr.r-table__agg').first()).toContainText('Jumlah');
   await expect(table.locator('tr.r-table__agg').first()).toContainText(/Jumlah \d{1,3}(\.\d{3})+/);  // other e2e tests change salaries
   expect(await axe(page), 'grouped report a11y').toEqual([]);
   await page.screenshot({ path: join(SHOTS, `IR-break-${wide ? 1440 : 390}.png`), fullPage: true });

   // the last page carries the total of every row
   // (other e2e tests add rows, so walk to whichever page is last)
   const next = page.getByRole('link', { name: 'Halaman berikutnya' });
   const status = page.locator('[data-ir-status]');
   while (await next.count()) {
      const before = await status.textContent();
      await next.click();
      await expect(status).not.toHaveText(before ?? '');
   }
   await expect(table.locator('tfoot')).toContainText('Total');
   await expect(table.locator('tfoot')).toContainText(/Jumlah \d{1,3}(\.\d{3})+/);

   // removing the group brings the column back
   await page.getByRole('link', { name: 'Hapus pengelompokan Departemen' }).click();
   await expect(table.getByRole('columnheader', { name: /^Departemen/ })).toHaveCount(1);
   await expect(table.locator('tr.r-table__break')).toHaveCount(0);
});

test('IR-B2 an aggregate that does not fit the column is refused with the reason', async ({ page }) => {
   await login(page, E2E.user3);
   const panel = page.locator('details.r-ir-filter').filter({ has: page.locator('summary', { hasText: 'Kelompok & total' }) });
   await panel.locator('summary').click();
   const agg = panel.getByRole('group', { name: 'Tambah agregat' });
   await agg.getByLabel('Fungsi').selectOption('avg');
   await agg.getByLabel('Hitung dari').selectOption({ label: 'Nama' });
   await agg.getByRole('button', { name: 'Hitung' }).click();
   await expect(page.getByText('Rata-rata tidak dapat dihitung untuk kolom Nama (bukan angka atau tanggal).')).toBeVisible();
});
