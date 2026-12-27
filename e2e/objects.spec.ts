import { join } from 'node:path';
import { axe, expect, test } from './fixtures.ts';
import { E2E } from './env.ts';

// Alat developer PR 2: Object Browser. A developer finds the karyawan table, reads its columns, sample rows and DDL,
// follows "Query di SQL Commands", and opens the page wizard from the table. The e2e database is shared, so row
// counts are not asserted.
const SHOTS = join(import.meta.dirname, '../replica/clone-screens');

test('OB-H1 find a table, columns, data, DDL, SQL Commands and the page wizard from it; axe', async ({ page }, info) => {
   test.slow();   // nine pages and three axe scans: under a full parallel run it needs more than the default 30 s
   const wide = info.project.name !== 'mobile';
   await page.goto('/builder/login');
   await page.getByLabel('Workspace').fill(E2E.ws);
   await page.getByLabel('Nama pengguna').fill('admin');
   await page.getByLabel('Kata sandi').fill(E2E.password);
   await page.getByRole('button', { name: 'Masuk', exact: true }).click();
   if (wide) await page.getByRole('link', { name: 'Object Browser' }).click();
   else await page.goto('/builder/objects');
   await expect(page.getByRole('heading', { name: 'Object Browser', level: 1 })).toBeVisible();

   // filter by kind with the keyboard: choosing a kind reloads the list
   await page.getByLabel('Jenis').selectOption('table');
   await expect(page).toHaveURL(/type=table/);
   await page.getByLabel('Nama berisi').fill('karyawan');
   await page.getByLabel('Nama berisi').press('Enter');
   const list = page.getByRole('table', { name: /^Objek di skema/ });
   await expect(list.getByRole('link', { name: 'karyawan', exact: true })).toBeVisible();
   expect(await axe(page), 'Object Browser list a11y').toEqual([]);
   await page.screenshot({ path: join(SHOTS, `OB-list-${wide ? 1440 : 390}.png`), fullPage: true });

   // the table: columns first
   await list.getByRole('link', { name: 'karyawan', exact: true }).click();
   await expect(page.getByRole('heading', { name: 'karyawan', level: 1 })).toBeVisible();
   const cols = page.getByRole('table', { name: 'Kolom karyawan' });
   await expect(cols.getByRole('cell', { name: 'empno', exact: true })).toBeVisible();
   await expect(cols.getByText('PK')).toBeVisible();
   await expect(page.getByRole('link', { name: /Tambah halaman di / }).first()).toBeVisible();
   expect(await axe(page), 'Object Browser table a11y').toEqual([]);
   await page.screenshot({ path: join(SHOTS, `OB-table-${wide ? 1440 : 390}.png`), fullPage: true });

   // sample rows, read as the workspace role
   await page.getByRole('navigation', { name: 'Bagian objek' }).getByRole('link', { name: 'Data' }).click();
   await expect(page.getByRole('table', { name: 'Hasil query' }).getByRole('cell', { name: 'Sri Wahyuni' })).toBeVisible();

   // DDL
   await page.getByRole('navigation', { name: 'Bagian objek' }).getByRole('link', { name: 'DDL' }).click();
   await expect(page.getByLabel('DDL karyawan')).toContainText(/create table \w+\.karyawan \(/);
   expect(await axe(page), 'Object Browser DDL a11y').toEqual([]);

   // to SQL Commands: the editor is filled, nothing has run
   await page.getByRole('navigation', { name: 'Bagian objek' }).getByRole('link', { name: 'Data' }).click();
   await page.getByRole('link', { name: 'Query di SQL Commands' }).click();
   await expect(page.getByRole('textbox', { name: 'Perintah SQL' })).toHaveValue(/^select \*\n {2}from karyawan$/);
   await expect(page.getByRole('table', { name: 'Hasil query' })).toHaveCount(0);

   // back to the table, then the page wizard with the table chosen
   await page.goBack();
   await page.getByRole('link', { name: /Tambah halaman di / }).first().click();
   await expect(page.getByRole('combobox', { name: /^Tabel di skema/ })).toHaveValue('karyawan');
   if (!wide) {
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow).toBeLessThanOrEqual(0);
   }
});
