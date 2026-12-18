import { join } from 'node:path';
import { axe, expect, login, test, APP } from './fixtures.ts';
import { E2E } from './env.ts';

// Saved reports of an interactive report (APEX Saved Reports): choose the columns, save the settings as a private
// report, open it from the Laporan menu, go back to the primary report, delete it. User staf (group SDM) may also
// save public reports on page 1. The report is removed again at the end: the e2e database is shared by all tests.
const SHOTS = join(import.meta.dirname, '../replica/clone-screens');

test('SR-H1 choose columns, save a private report, open it again, delete it; keyboard and axe', async ({ page, db }, info) => {
   const name = `Laporan e2e ${info.project.name}`;
   const wide = info.project.name !== 'mobile';
   try {
      await login(page, E2E.user3);
      const table = page.getByRole('table', { name: 'Daftar karyawan' });
      await expect(table.getByRole('columnheader')).toHaveCount(7);

      // Kolom: hide Tanggal masuk and Status
      await page.locator('summary').filter({ hasText: 'Kolom' }).click();
      await page.getByRole('checkbox', { name: 'Tanggal masuk' }).uncheck();
      await page.getByRole('checkbox', { name: 'Status' }).uncheck();
      await page.getByRole('button', { name: 'Terapkan' }).click();
      await expect(table.getByRole('columnheader')).toHaveCount(5);
      await expect(page.getByText('Kolom: 5 dari 7')).toBeVisible();
      await expect(page).toHaveURL(`${APP}/1`);

      // Laporan: save as a private report, opened with the keyboard
      await page.locator('summary').filter({ hasText: 'Laporan' }).focus();
      await page.keyboard.press('Enter');
      await page.getByLabel('Nama laporan').fill(name);
      await expect(page.getByRole('radio', { name: /^Pribadi/ })).toBeChecked();
      await expect(page.getByRole('radio', { name: /^Publik/ })).toBeVisible();
      expect(await axe(page), 'report panel a11y').toEqual([]);
      await page.screenshot({ path: join(SHOTS, `IR-saved-panel-${wide ? 1440 : 390}.png`) });
      await page.getByRole('button', { name: 'Simpan', exact: true }).click();
      await expect(page.getByText(`Laporan pribadi “${name}” disimpan.`)).toBeVisible();
      await expect(page.getByText(`Laporan: ${name}`)).toBeVisible();
      await expect(table.getByRole('columnheader')).toHaveCount(5);
      expect(await axe(page), 'saved report a11y').toEqual([]);
      await page.screenshot({ path: join(SHOTS, `IR-saved-${wide ? 1440 : 390}.png`) });

      // back to the primary report: every column again
      await page.locator('summary').filter({ hasText: 'Laporan' }).click();
      await page.getByLabel('Buka laporan').selectOption({ label: 'Laporan utama' });
      await page.getByRole('button', { name: 'Buka', exact: true }).click();
      await expect(table.getByRole('columnheader')).toHaveCount(7);
      await expect(page.getByText(`Laporan: ${name}`)).toHaveCount(0);

      // open it again, then delete it (confirmed)
      await page.locator('summary').filter({ hasText: 'Laporan' }).click();
      await page.getByLabel('Buka laporan').selectOption({ label: name });
      await page.getByRole('button', { name: 'Buka', exact: true }).click();
      await expect(table.getByRole('columnheader')).toHaveCount(5);
      await page.locator('summary').filter({ hasText: 'Laporan' }).click();
      page.once('dialog', d => { expect(d.message()).toBe(`Hapus laporan “${name}”?`); return d.accept(); });
      await page.getByRole('button', { name: 'Hapus', exact: true }).click();
      await expect(page.getByText(`Laporan “${name}” dihapus.`)).toBeVisible();
      await expect(table.getByRole('columnheader')).toHaveCount(7);
   } finally {
      await db.query('delete from rpx.saved_reports where name = $1', [name]);
   }
});

test('SR-N1 a user outside the group is offered private reports only', async ({ page }) => {
   await login(page, E2E.user2);
   await page.locator('summary').filter({ hasText: 'Laporan' }).click();
   await expect(page.getByLabel('Nama laporan')).toBeVisible();
   await expect(page.getByRole('radio')).toHaveCount(0);
   await expect(page.getByRole('checkbox', { name: 'Buka saat saya masuk (laporan pribadi)' })).toBeVisible();
});
