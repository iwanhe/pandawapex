// Paket C PR #58: the Actions of the interactive grid on emp page 6 (Filter, Kolom, Total, Laporan, CSV/Excel),
// desktop 1440 and mobile 390. The e2e database is shared, so the checks look for seed rows, not row counts.
import { join } from 'node:path';
import { test, expect, login, axe, APP } from './fixtures.ts';
import { E2E } from './env.ts';

const SHOTS = join(import.meta.dirname, '../replica/clone-screens');
const width = () => (test.info().project.name === 'mobile' ? 390 : 1440);

test.describe('grid actions', () => {
   test('GRID-A1 filter, hide a column and add a total from the toolbar; axe clean', async ({ page }) => {
      await login(page, E2E.user, E2E.password, `${APP}/6?grid_karyawan__reset=1`);
      const grid = page.getByRole('grid', { name: 'Karyawan' });
      await expect(grid.getByRole('gridcell', { name: 'Agus Prasetyo' })).toBeVisible();

      // Filter: Gaji pokok ≥ 14.000.000
      await page.locator('summary').filter({ hasText: 'Filter' }).click();
      await page.getByRole('combobox', { name: 'Kolom' }).selectOption({ label: 'Gaji pokok (Rp)' });
      await page.getByRole('combobox', { name: 'Operator' }).selectOption({ label: '≥' });
      await page.getByRole('textbox', { name: 'Nilai' }).fill('14000000');
      expect(await axe(page), 'filter panel').toEqual([]);
      await page.getByRole('button', { name: 'Terapkan' }).click();
      await expect(grid.getByRole('gridcell', { name: 'Sri Wahyuni' })).toBeVisible();
      await expect(grid.getByRole('gridcell', { name: 'Agus Prasetyo' })).toHaveCount(0);
      await expect(page.getByText('Gaji pokok (Rp) ≥ 14.000.000')).toBeVisible();
      await expect(page).toHaveURL(`${APP}/6#grid_karyawan`);

      // Kolom: Nama is always shown; hide Jabatan
      await page.locator('summary').filter({ hasText: 'Kolom' }).click();
      await expect(page.getByRole('checkbox', { name: 'Nama (selalu tampil)' })).toBeDisabled();
      await page.getByRole('checkbox', { name: 'Jabatan' }).uncheck();
      await page.getByRole('button', { name: 'Terapkan' }).click();
      await expect(grid.getByRole('columnheader', { name: 'Jabatan' })).toHaveCount(0);
      await expect(page.getByText('Kolom: 6 dari 7')).toBeVisible();

      // Total: Jumlah gaji under the rows
      await page.locator('summary').filter({ hasText: 'Total' }).click();
      await page.getByRole('combobox', { name: 'Fungsi' }).selectOption({ label: 'Jumlah' });
      await page.getByRole('combobox', { name: 'Hitung dari' }).selectOption({ label: 'Gaji pokok (Rp)' });
      await page.getByRole('button', { name: 'Hitung' }).click();
      await expect(grid.getByRole('rowheader', { name: 'Total' })).toBeVisible();
      await expect(grid.locator('tfoot')).toContainText('Jumlah');
      expect(await axe(page), 'grid with filter, columns and total').toEqual([]);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: join(SHOTS, `GRID-actions-${width()}.png`), fullPage: true });

      // the chips take each one away; Atur ulang clears the rest
      await page.getByRole('link', { name: /^Hapus filter Gaji pokok/ }).click();
      await expect(grid.getByRole('gridcell', { name: 'Agus Prasetyo' })).toBeVisible();
      await page.getByRole('link', { name: 'Atur ulang' }).click();
      await expect(grid.getByRole('columnheader', { name: 'Jabatan' })).toBeVisible();
      await expect(grid.locator('tfoot')).toHaveCount(0);
   });

   test('GRID-A2 a toolbar form asks before unsaved changes are lost; CSV downloads what the grid shows', async ({ page }) => {
      await login(page, E2E.user, E2E.password, `${APP}/6?grid_karyawan__reset=1`);
      const grid = page.getByRole('grid', { name: 'Karyawan' });
      const cell = grid.getByRole('gridcell', { name: 'Staf Penerimaan' });
      await cell.dblclick();
      await page.getByRole('textbox', { name: /^Jabatan, baris \d+$/ }).fill('Staf Penerimaan Barang');
      await page.keyboard.press('Enter');
      await expect(page.getByRole('button', { name: 'Simpan' })).toBeEnabled();
      // the search form reloads the page: dismissing the question keeps the edit
      let asked = '';
      page.once('dialog', d => { asked = d.message(); void d.dismiss(); });
      await page.getByRole('searchbox', { name: 'Cari di Karyawan' }).fill('Sri');
      await page.getByRole('button', { name: 'Cari', exact: true }).click();
      expect(asked).toContain('belum disimpan');
      await expect(grid.getByRole('gridcell', { name: 'Staf Penerimaan Barang' })).toBeVisible();
      // accepting reloads without the edit
      page.once('dialog', d => void d.accept());
      await page.getByRole('button', { name: 'Cari', exact: true }).click();
      await expect(grid.getByRole('gridcell', { name: 'Sri Wahyuni' })).toBeVisible();
      await expect(grid.getByRole('gridcell', { name: 'Agus Prasetyo' })).toHaveCount(0);

      const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'CSV' }).click()]);
      expect(dl.suggestedFilename()).toMatch(/^emp-grid_karyawan-\d{4}-\d{2}-\d{2}\.csv$/);
      const text = await (await dl.createReadStream()).toArray().then(b => Buffer.concat(b).toString('utf8'));
      expect(text).toContain('Sri Wahyuni');
      expect(text).not.toContain('Agus Prasetyo');
   });
});
