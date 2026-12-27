import { join } from 'node:path';
import { axe, expect, test } from './fixtures.ts';
import { E2E } from './env.ts';

// Alat developer PR 1: SQL Commands in the builder. A developer types a query, runs it with Ctrl+Enter, tries a change
// that is rolled back, and reuses a statement from the history. The e2e database is shared, so counts are not asserted.
const SHOTS = join(import.meta.dirname, '../replica/clone-screens');

test('SQL-H1 query with Ctrl+Enter, a change rolled back, Pakai lagi from the history; axe', async ({ page }, info) => {
   const wide = info.project.name !== 'mobile';
   await page.goto('/builder/login');
   await page.getByLabel('Workspace').fill(E2E.ws);
   await page.getByLabel('Nama pengguna').fill('admin');
   await page.getByLabel('Kata sandi').fill(E2E.password);
   await page.getByRole('button', { name: 'Masuk', exact: true }).click();
   if (wide) await page.getByRole('link', { name: 'SQL Commands' }).click();
   else await page.goto('/builder/sql');
   await expect(page.getByRole('heading', { name: 'SQL Commands', level: 1 })).toBeVisible();

   // a query, run from the keyboard
   const box = page.getByRole('textbox', { name: 'Perintah SQL' });
   await expect(box).toBeFocused();
   await box.fill("select empno, nama, gaji, aktif\n  from karyawan\n where nama in ('Sri Wahyuni', 'Agus Prasetyo')\n order by nama");
   await page.keyboard.press('Control+Enter');
   const rows = page.getByRole('table', { name: 'Hasil query' });
   await expect(rows.getByRole('cell', { name: 'Sri Wahyuni' })).toBeVisible();
   await expect(page.getByRole('status').filter({ hasText: /^2 baris · \d+ ms$/ })).toBeVisible();
   await expect(box).toHaveValue(/order by nama$/);
   expect(await axe(page), 'SQL Commands with a result a11y').toEqual([]);
   await page.screenshot({ path: join(SHOTS, `SQL-commands-${wide ? 1440 : 390}.png`), fullPage: true });

   // a change: shown, then rolled back (the box is not ticked)
   await box.fill("update karyawan set jabatan = jabatan where nama = 'Sri Wahyuni'");
   await page.getByRole('button', { name: 'Jalankan' }).click();
   await expect(page.getByText(/^1 baris diubah · dibatalkan \(rollback\)$/)).toBeVisible();
   await expect(page.getByRole('checkbox', { name: 'Simpan perubahan (commit)' })).not.toBeChecked();

   // an error says where
   await box.fill('select nmaa from karyawan');
   await page.getByRole('button', { name: 'Jalankan' }).click();
   await expect(page.getByRole('alert')).toContainText('Baris 1, kolom 8');

   // the history: the query is there; Pakai lagi brings it back into the editor
   const history = page.getByRole('table', { name: 'Riwayat perintah' });
   await history.getByRole('link', { name: /^Pakai lagi: select empno, nama, gaji, aktif/ }).first().click();
   await expect(page.getByRole('textbox', { name: 'Perintah SQL' })).toHaveValue(/^select empno, nama, gaji, aktif/);
   expect(await axe(page), 'SQL Commands with history a11y').toEqual([]);
});
