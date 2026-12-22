import { join } from 'node:path';
import { APP, axe, expect, login, test } from './fixtures.ts';
import { E2E } from './env.ts';

// Paket B runtime sesi 2: collection (padanan APEX_COLLECTION). emp page 9 gathers salary raise proposals in the
// session's collection USULAN_GAJI, then submits them all at once. Each test signs in anew, so each has its own list.
const SHOTS = join(import.meta.dirname, '../replica/clone-screens');

async function pick(page: import('@playwright/test').Page, search: string) {
   await page.getByRole('button', { name: 'Pilih Karyawan dari daftar' }).click();
   const dlg = page.getByRole('dialog', { name: 'Karyawan' });
   await expect(dlg).toBeVisible();
   await dlg.getByLabel('Cari').fill(search);
   await expect(dlg.getByRole('option')).toHaveCount(1);
   await dlg.getByLabel('Cari').press('ArrowDown');
   await dlg.getByLabel('Cari').press('Enter');
   await expect(dlg).toBeHidden();
}

test('COL-H1 add proposals to the list, replace one, submit them all; the list empties; axe', async ({ page, db }, info) => {
   const wide = info.project.name !== 'mobile';
   await login(page, E2E.user, E2E.password, `${APP}/9`);
   await expect(page.getByRole('heading', { name: 'Tambah usulan' })).toBeVisible();
   const daftar = page.locator('#daftar');
   await expect(daftar.getByText('Belum ada usulan.', { exact: false })).toBeVisible();

   await pick(page, 'yusuf');
   await page.getByLabel('Kenaikan (%)').fill('10');
   await page.getByRole('button', { name: 'Tambah ke daftar' }).click();
   await expect(page.getByText('Usulan masuk ke daftar.')).toBeVisible();
   await expect(daftar.getByRole('cell', { name: 'Yusuf Hidayat' })).toBeVisible();

   await pick(page, 'sri wah');
   await page.getByLabel('Kenaikan (%)').fill('7,5');
   await page.getByLabel('Kenaikan (%)').press('Enter');
   await expect(daftar.getByRole('cell', { name: 'Sri Wahyuni' })).toBeVisible();
   await expect(daftar.getByRole('row')).toHaveCount(3);     // header + 2

   // Yusuf again: his proposal is replaced, not added twice
   await pick(page, 'yusuf');
   await page.getByLabel('Kenaikan (%)').fill('5');
   await page.getByRole('button', { name: 'Tambah ke daftar' }).click();
   await expect(daftar.getByRole('cell', { name: 'Yusuf Hidayat' })).toHaveCount(1);
   await expect(daftar.getByRole('cell', { name: '5', exact: true })).toBeVisible();
   await expect(page.locator('#ajukan')).toContainText('2');
   expect(await axe(page), 'usulan page a11y').toEqual([]);
   await page.screenshot({ path: join(SHOTS, `COL-usulan-${wide ? 1440 : 390}.png`), fullPage: true });

   const before = (await db.query(`select count(*)::int as n from ${E2E.schema}.usulan_gaji`)).rows[0].n;
   await page.getByRole('button', { name: 'Ajukan semua' }).click();
   await expect(page.getByText('Usulan gaji diajukan.')).toBeVisible();
   await expect(daftar.getByText('Belum ada usulan.', { exact: false })).toBeVisible();
   await expect(page.locator('#diajukan').getByRole('cell', { name: 'Yusuf Hidayat' }).first()).toBeVisible();
   const after = (await db.query(`select count(*)::int as n from ${E2E.schema}.usulan_gaji`)).rows[0].n;
   expect(after - before).toBe(2);

   // nothing left to submit
   await page.getByRole('button', { name: 'Ajukan semua' }).click();
   await expect(page.getByText('Daftar usulan masih kosong.').first()).toBeVisible();
});
