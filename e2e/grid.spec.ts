// A2 sesi 1 and 2: interactive grid on emp page 6 (Edit cepat), desktop 1440 and mobile 390.
// Sesi 2: validations per row (errors on the cell) and rights per operation (staf may not delete).
// Sesi 3: master-detail on emp page 7 (departemen -> tim): the detail follows the selected master row.
// Sesi 4: row processes and link columns on page 6.
import { join } from 'node:path';
import { test, expect, login, axe, APP } from './fixtures.ts';
import { E2E } from './env.ts';

const SHOTS = join(import.meta.dirname, '../replica/clone-screens');
const shot = (page: import('@playwright/test').Page, id: string) =>
   page.screenshot({ path: join(SHOTS, `${id}-${test.info().project.name === 'mobile' ? 390 : 1440}.png`), fullPage: true });
const tag = () => `${test.info().project.name}-${Date.now().toString(36)}`;

test.describe('A2 interactive grid', () => {
   test('G-H1 keyboard: arrows move, typing edits, Enter keeps, Simpan saves; axe clean', async ({ page, db }) => {
      const nama = `Grid Satu ${tag()}`;
      await db.query(`insert into ${E2E.schema}.karyawan (nama, gaji, jabatan) values ($1, 1000000, 'Awal')`, [nama]);
      await login(page, E2E.user, E2E.password, `${APP}/6`);
      // search so the row is on screen whatever else other tests added
      await page.getByRole('searchbox', { name: 'Cari di Karyawan' }).fill(nama);
      await page.getByRole('button', { name: 'Cari', exact: true }).click();
      const grid = page.getByRole('grid', { name: 'Karyawan' });
      await expect(grid.getByRole('row')).toHaveCount(2);
      expect(await axe(page)).toEqual([]);
      const save = page.getByRole('button', { name: 'Simpan' });
      await expect(save).toBeDisabled();
      // one tab stop: the first cell; then arrows to Jabatan (3rd column)
      const first = grid.getByRole('gridcell').first();
      await first.focus();
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowRight');
      const jab = grid.getByRole('gridcell', { name: 'Awal' });
      await expect(jab).toBeFocused();
      await page.keyboard.type('Analis');   // typing starts editing with what was typed
      const editor = page.getByRole('textbox', { name: /^Jabatan, baris \d+$/ });
      await expect(editor).toHaveValue('Analis');
      await page.keyboard.press('Escape');  // cancel: the old value comes back
      await expect(jab).toHaveText('Awal');
      await expect(jab).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(editor).toHaveValue('Awal');
      await editor.fill('Analis data');
      await page.keyboard.press('Enter');
      await expect(grid.getByRole('gridcell', { name: 'Analis data' })).toBeFocused();
      await expect(save).toBeEnabled();
      // the switch flips with the space bar
      await page.keyboard.press('End');
      await page.keyboard.press('ArrowLeft');
      await expect(grid.getByRole('gridcell', { name: 'Ya' })).toBeFocused();
      await page.keyboard.press(' ');
      await expect(grid.getByRole('gridcell', { name: 'Tidak' })).toBeFocused();
      expect(await axe(page)).toEqual([]);
      await save.click();
      await expect(page.getByRole('status').filter({ hasText: '1 baris disimpan (1 diubah).' })).toBeVisible();
      const row = (await db.query(`select jabatan, aktif from ${E2E.schema}.karyawan where nama = $1`, [nama])).rows[0];
      expect(row).toEqual({ jabatan: 'Analis data', aktif: false });
      await expect(page.getByRole('button', { name: 'Simpan' })).toBeDisabled();
      await shot(page, 'A2-grid');
   });

   test('G-H2 add a row with every kind of cell, save, then delete it', async ({ page, db }) => {
      const nama = `Grid Baru ${tag()}`;
      await login(page, E2E.user, E2E.password, `${APP}/6`);
      await page.getByRole('button', { name: 'Tambah baris' }).click();
      // the new row is on top and its first editable cell is open
      await expect(page.getByRole('textbox', { name: 'Nama, baris baru 1' })).toBeFocused();
      // Tab keeps the value and opens the next cell, like data entry in a spreadsheet
      await page.keyboard.type(nama);
      await page.keyboard.press('Tab');
      await expect(page.getByRole('textbox', { name: 'Jabatan, baris baru 1' })).toBeFocused();
      await page.keyboard.press('Tab');                     // Jabatan stays empty
      await page.getByRole('combobox', { name: 'Departemen, baris baru 1' }).selectOption({ label: 'Produksi' });
      await page.keyboard.press('Tab');
      await page.getByLabel('Tanggal masuk, baris baru 1').fill('2026-12-01');
      await page.keyboard.press('Tab');
      await page.keyboard.type('4500000');
      await page.keyboard.press('Enter');
      await expect(page.getByRole('row').filter({ hasText: nama }).getByRole('gridcell', { name: '4.500.000' })).toBeFocused();
      await page.getByRole('button', { name: 'Simpan' }).click();
      await expect(page.getByRole('status').filter({ hasText: '1 baris disimpan (1 baru).' })).toBeVisible();
      const row = (await db.query(`select k.tgl_masuk::text, k.gaji::int, k.aktif, d.nama as dept from ${E2E.schema}.karyawan k
                                   join ${E2E.schema}.departemen d using (deptno) where k.nama = $1`, [nama])).rows;
      expect(row).toEqual([{ tgl_masuk: '2026-12-01', gaji: 4500000, aktif: true, dept: 'Produksi' }]);

      await page.getByRole('searchbox', { name: 'Cari di Karyawan' }).fill(nama);
      await page.getByRole('button', { name: 'Cari', exact: true }).click();
      const grid = page.getByRole('grid', { name: 'Karyawan' });
      await grid.getByRole('button', { name: /^Hapus baris \d+$/ }).click();
      await expect(grid.getByRole('button', { name: /^Batal hapus baris/ })).toBeFocused();
      await page.getByRole('button', { name: 'Simpan' }).click();
      await expect(page.getByRole('status').filter({ hasText: '1 baris disimpan (1 dihapus).' })).toBeVisible();
      expect((await db.query(`select 1 from ${E2E.schema}.karyawan where nama = $1`, [nama])).rowCount).toBe(0);
   });

   test('G-E1 wrong cells: nothing saved, problems listed and marked, a problem link goes to its cell', async ({ page, db }) => {
      await login(page, E2E.user, E2E.password, `${APP}/6`);
      const before = (await db.query(`select count(*)::int as n from ${E2E.schema}.karyawan`)).rows[0].n;
      await page.getByRole('button', { name: 'Tambah baris' }).click();
      await page.keyboard.press('Tab');                     // Nama left empty, Jabatan filled
      await page.keyboard.type('Tanpa nama');
      await page.keyboard.press('Enter');
      await page.getByRole('button', { name: 'Simpan' }).click();
      const problems = page.getByRole('alert').filter({ hasText: 'Perubahan belum disimpan' });
      await expect(problems).toBeVisible();
      await expect(problems).toBeFocused();
      await expect(problems.getByRole('button')).toHaveText([
         'Baris baru 1, Nama: Nama wajib diisi.', 'Baris baru 1, Tanggal masuk: Tanggal masuk wajib diisi.', 'Baris baru 1, Gaji pokok (Rp): Gaji pokok (Rp) wajib diisi.',
      ]);
      expect((await db.query(`select count(*)::int as n from ${E2E.schema}.karyawan`)).rows[0].n).toBe(before);
      await problems.getByRole('button', { name: /Nama wajib diisi/ }).click();
      const cell = page.getByRole('grid', { name: 'Karyawan' }).getByRole('gridcell', { name: /Nama wajib diisi/ });
      await expect(cell).toBeFocused();
      await expect(cell).toHaveAttribute('aria-invalid', 'true');
      expect(await axe(page)).toEqual([]);
      // throw the new row away again
      await page.getByRole('button', { name: 'Hapus baris baru 1' }).click();
      await expect(page.getByRole('button', { name: 'Simpan' })).toBeDisabled();
   });

   test('G-V1 a page validation runs per row: the duplicate name is marked on its cell, nothing is saved; axe clean', async ({ page, db }) => {
      const nama = `Grid Kembar ${tag()}`;
      await db.query(`insert into ${E2E.schema}.karyawan (nama, gaji, jabatan) values ($1, 1000000, 'Awal')`, [nama]);
      const before = (await db.query(`select count(*)::int as n from ${E2E.schema}.karyawan`)).rows[0].n;
      await login(page, E2E.user, E2E.password, `${APP}/6`);
      await page.getByRole('button', { name: 'Tambah baris' }).click();
      await page.keyboard.type(nama.toUpperCase());           // same name, other case
      await page.keyboard.press('Tab');
      await page.keyboard.type('Manajer Mutu');                 // a manager without a department
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
      await page.getByLabel('Tanggal masuk, baris baru 1').fill('2026-12-01');
      await page.keyboard.press('Tab');
      await page.keyboard.type('4500000');
      await page.keyboard.press('Enter');
      await page.getByRole('button', { name: 'Simpan' }).click();
      const problems = page.getByRole('alert').filter({ hasText: 'Perubahan belum disimpan' });
      await expect(problems).toBeFocused();
      await expect(problems.getByRole('button')).toHaveText([
         'Baris baru 1, Nama: Nama ini sudah dipakai karyawan lain.', 'Baris baru 1, Jabatan: Manajer harus punya departemen.',
      ]);
      expect((await db.query(`select count(*)::int as n from ${E2E.schema}.karyawan`)).rows[0].n).toBe(before);
      await problems.getByRole('button', { name: /Manajer harus punya departemen/ }).click();
      const cell = page.getByRole('grid', { name: 'Karyawan' }).getByRole('gridcell', { name: /Manajer harus punya departemen/ });
      await expect(cell).toBeFocused();
      await expect(cell).toHaveAttribute('aria-invalid', 'true');
      expect(await axe(page)).toEqual([]);
      await shot(page, 'A2-validasi');
      await page.getByRole('button', { name: 'Hapus baris baru 1' }).click();
   });

   test('G-V2 staf may add and change rows but is offered no Hapus on stored rows', async ({ page }) => {
      await login(page, E2E.user3, E2E.password, `${APP}/6`);
      const grid = page.getByRole('grid', { name: 'Karyawan' });
      await expect(grid.getByRole('row').nth(1)).toBeVisible();
      await expect(grid.getByRole('button', { name: /^Hapus baris \d+$/ })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Tambah baris' })).toBeVisible();
      // a new row can still be thrown away before it is saved
      await page.getByRole('button', { name: 'Tambah baris' }).click();
      await expect(page.getByRole('button', { name: 'Hapus baris baru 1' })).toBeVisible();
      await page.getByRole('button', { name: 'Hapus baris baru 1' }).click();
      await expect(page.getByRole('button', { name: 'Simpan' })).toBeDisabled();
      expect(await axe(page)).toEqual([]);
      await shot(page, 'A2-hak-staf');
   });

   test('G-E2 unsaved changes are confirmed before sorting reloads the page', async ({ page }) => {
      await login(page, E2E.user, E2E.password, `${APP}/6`);
      await page.getByRole('button', { name: 'Tambah baris' }).click();
      await page.keyboard.type('Belum disimpan');
      await page.keyboard.press('Enter');
      page.once('dialog', d => { expect(d.message()).toContain('belum disimpan'); void d.dismiss(); });
      await page.getByRole('link', { name: /^Jabatan\s*, urutkan/ }).click();
      await expect(page.getByRole('gridcell', { name: 'Belum disimpan' })).toBeVisible();
      page.once('dialog', d => void d.accept());
      await page.getByRole('link', { name: /^Jabatan\s*, urutkan/ }).click();
      await expect(page.getByRole('columnheader', { name: /Jabatan/ })).toHaveAttribute('aria-sort', 'ascending');
      await expect(page.getByRole('gridcell', { name: 'Belum disimpan' })).toHaveCount(0);
   });

   test('G-E3 without JavaScript the grid is a read-only table', async ({ browser }) => {
      const ctx = await browser.newContext({ javaScriptEnabled: false, baseURL: test.info().project.use.baseURL });
      const page = await ctx.newPage();
      await login(page, E2E.user, E2E.password, `${APP}/6`);
      await expect(page.getByRole('table', { name: 'Karyawan' })).toBeVisible();
      await expect(page.getByRole('grid')).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Tambah baris' })).toBeHidden();
      await expect(page.getByRole('button', { name: 'Simpan' })).toBeHidden();
      await ctx.close();
   });

   // Sesi 4: row processes (emp page 6 writes every saved row to riwayat_karyawan) and link columns (No. opens the form)
   test('G-P1 a row process records each saved row; the history region lists it after a reload', async ({ page, db }) => {
      const nama = `Grid Riwayat ${tag()}`;
      await db.query(`insert into ${E2E.schema}.karyawan (nama, gaji) values ($1, 1000000)`, [nama]);
      await login(page, E2E.user, E2E.password, `${APP}/6`);
      await page.getByRole('searchbox', { name: 'Cari di Karyawan' }).fill(nama);
      await page.getByRole('button', { name: 'Cari', exact: true }).click();
      const grid = page.getByRole('grid', { name: 'Karyawan' });
      await expect(grid.getByRole('row')).toHaveCount(2);
      await grid.getByRole('gridcell', { name: '1.000.000' }).dblclick();
      await page.getByRole('textbox', { name: /^Gaji pokok \(Rp\), baris \d+$/ }).fill('1.250.000');
      await page.keyboard.press('Enter');
      await page.getByRole('button', { name: 'Simpan' }).click();
      await expect(page.getByRole('status').filter({ hasText: '1 baris disimpan (1 diubah).' })).toBeVisible();
      const hist = (await db.query(`select aksi, gaji::int, oleh from ${E2E.schema}.riwayat_karyawan where nama = $1`, [nama])).rows;
      expect(hist).toEqual([{ aksi: 'U', gaji: 1250000, oleh: E2E.user }]);
      await page.reload();
      await expect(page.getByRole('heading', { name: 'Riwayat perubahan' })).toBeVisible();
      expect(await axe(page)).toEqual([]);
      await shot(page, 'A2-riwayat');
      // the popup list of employees on page 4 (F04-I2) is ordered by name: keep it as the seed left it
      await db.query(`delete from ${E2E.schema}.karyawan where nama = $1`, [nama]);
   });

   test('G-L1 link column: No. opens the form in a dialog from the keyboard; unsaved changes are confirmed first', async ({ page, db }) => {
      const nama = `Grid Link ${tag()}`;
      const no = (await db.query(`insert into ${E2E.schema}.karyawan (nama, gaji) values ($1, 1000000) returning empno::text`, [nama])).rows[0].empno;
      await login(page, E2E.user, E2E.password, `${APP}/6`);
      await page.getByRole('searchbox', { name: 'Cari di Karyawan' }).fill(nama);
      await page.getByRole('button', { name: 'Cari', exact: true }).click();
      const grid = page.getByRole('grid', { name: 'Karyawan' });
      await expect(grid.getByRole('row')).toHaveCount(2);
      // from the Nama cell, Home goes to the link cell; Enter opens the form for that row
      await grid.getByRole('gridcell', { name: nama }).click();
      await page.keyboard.press('Home');
      const link = grid.getByRole('link', { name: no, exact: true });
      await expect(link).toBeFocused();
      await page.keyboard.press('Enter');
      const form = page.frameLocator('dialog iframe');
      await expect(form.getByLabel('Nama lengkap')).toHaveValue(nama);
      expect(await axe(page)).toEqual([]);
      await shot(page, 'A2-link');
      await form.getByRole('button', { name: 'Batal' }).click();
      await expect(page.locator('dialog[open]')).toHaveCount(0);
      // a changed cell: the dialog would reload the grid when saved, so it asks first
      await grid.getByRole('gridcell', { name: nama }).dblclick();
      await page.keyboard.type(' diubah');
      await page.keyboard.press('Enter');
      page.once('dialog', d => { expect(d.message()).toContain('belum disimpan'); void d.dismiss(); });
      await link.click();
      await expect(page.locator('dialog[open]')).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Simpan' })).toBeEnabled();
      await db.query(`delete from ${E2E.schema}.karyawan where nama = $1`, [nama]);
   });

   // two departments of this test's own (other tests change the seed rows), each with one member
   async function departments(db: import('pg').Pool, t: string) {
      const ids: string[] = [];
      for (const x of ['A', 'B']) {
         const d = (await db.query(`insert into ${E2E.schema}.departemen (nama, lokasi) values ($1, 'Kudus') returning deptno::text`, [`MD ${t} ${x}`])).rows[0].deptno;
         await db.query(`insert into ${E2E.schema}.karyawan (nama, gaji, deptno) values ($1, 1000000, $2)`, [`Anggota ${t} ${x}`, d]);
         ids.push(d);
      }
      return ids;
   }
   async function openMaster(page: import('@playwright/test').Page, t: string) {
      await login(page, E2E.user, E2E.password, `${APP}/7`);
      await page.getByRole('searchbox', { name: 'Cari di Departemen' }).fill(`MD ${t}`);
      await page.getByRole('searchbox', { name: 'Cari di Departemen' }).press('Enter');
      await expect(page.getByRole('grid', { name: 'Departemen' }).getByRole('row')).toHaveCount(3);
   }

   test('G-M1 master-detail: pick a department from the keyboard, its team shows, a new team row joins it; axe clean', async ({ page, db }) => {
      const t = tag();
      const nama = `Tim Baru ${t}`;
      await departments(db, t);
      await openMaster(page, t);
      const master = page.getByRole('grid', { name: 'Departemen' });
      const detail = page.getByRole('grid', { name: 'Tim' });
      // the first department shown is selected at first
      await expect(master.getByRole('link', { name: `Tim untuk MD ${t} A` })).toHaveAttribute('aria-current', 'true');
      await expect(page.getByText(`Departemen: MD ${t} A`)).toBeVisible();
      await expect(detail.getByRole('gridcell', { name: `Anggota ${t} A` })).toBeVisible();
      expect(await axe(page)).toEqual([]);
      // keyboard: to the second row, then its link cell, Enter opens its team
      await master.getByRole('gridcell', { name: `MD ${t} B`, exact: true }).click();
      await page.keyboard.press('End');
      await page.keyboard.press('ArrowLeft');
      await expect(master.getByRole('link', { name: `Tim untuk MD ${t} B` })).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page.getByText(`Departemen: MD ${t} B`)).toBeVisible();
      await expect(master.getByRole('link', { name: `Tim untuk MD ${t} B` })).toHaveAttribute('aria-current', 'true');
      await expect(detail.getByRole('gridcell', { name: `Anggota ${t} B` })).toBeVisible();
      await expect(detail.getByRole('gridcell', { name: `Anggota ${t} A` })).toHaveCount(0);
      // a new team row: no department to pick, it belongs to B
      await page.getByRole('button', { name: 'Tambah baris' }).nth(1).click();
      await expect(page.getByRole('textbox', { name: 'Nama, baris baru 1' })).toBeFocused();
      await page.keyboard.type(nama);
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
      await page.getByLabel('Tanggal masuk, baris baru 1').fill('2026-12-01');
      await page.keyboard.press('Tab');
      await page.keyboard.type('5100000');
      await page.keyboard.press('Enter');
      await page.getByRole('button', { name: 'Simpan' }).nth(1).click();
      await expect(page.getByRole('status').filter({ hasText: '1 baris disimpan (1 baru).' })).toBeVisible();
      await expect(detail.getByRole('gridcell', { name: nama })).toBeVisible();
      const row = (await db.query(`select d.nama from ${E2E.schema}.karyawan k join ${E2E.schema}.departemen d using (deptno) where k.nama = $1`, [nama])).rows;
      expect(row).toEqual([{ nama: `MD ${t} B` }]);
      expect(await axe(page)).toEqual([]);
      await shot(page, 'A2-master-detail');
   });

   test('G-M2 unsaved detail changes are confirmed before another department is picked', async ({ page, db }) => {
      const t = tag();
      await departments(db, t);
      await openMaster(page, t);
      const master = page.getByRole('grid', { name: 'Departemen' });
      await page.getByRole('button', { name: 'Tambah baris' }).nth(1).click();
      await page.keyboard.type('Belum disimpan');
      await page.keyboard.press('Enter');
      page.once('dialog', d => { expect(d.message()).toContain('belum disimpan'); void d.dismiss(); });
      await master.getByRole('link', { name: `Tim untuk MD ${t} B` }).click();
      await expect(page.getByText(`Departemen: MD ${t} A`)).toBeVisible();
      await expect(page.getByRole('gridcell', { name: 'Belum disimpan' })).toBeVisible();
      page.once('dialog', d => void d.accept());
      await master.getByRole('link', { name: `Tim untuk MD ${t} B` }).click();
      await expect(page.getByText(`Departemen: MD ${t} B`)).toBeVisible();
      await expect(page.getByRole('gridcell', { name: 'Belum disimpan' })).toHaveCount(0);
   });
});
