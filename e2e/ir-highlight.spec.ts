import { join } from 'node:path';
import { axe, expect, login, test } from './fixtures.ts';
import { E2E } from './env.ts';

// Highlights and the summary view of an interactive report (APEX Actions > Format > Highlight, Actions > Group By /
// Chart), page 1 of the example app. Settings live in the user's session, so nothing needs cleaning up afterwards.
const SHOTS = join(import.meta.dirname, '../replica/clone-screens');

test('IR-H1 highlight rows with the keyboard, then a summary chart and back to the rows; axe', async ({ page }, info) => {
   const wide = info.project.name !== 'mobile';
   await login(page, E2E.user3);
   const table = page.getByRole('table', { name: 'Daftar karyawan' });
   const hl = page.locator('details.r-ir-filter').filter({ has: page.locator('summary', { hasText: 'Sorot' }) });
   // highest salaries first, so page 1 has rows to colour whatever other tests did to the data
   await page.getByRole('link', { name: /^Gaji \(Rp\)/ }).click();
   await page.getByRole('link', { name: /^Gaji \(Rp\).*urutkan turun/ }).click();
   await expect(table.getByRole('columnheader', { name: /^Gaji/ })).toHaveAttribute('aria-sort', 'descending');

   await hl.locator('summary').focus();
   await page.keyboard.press('Enter');
   await hl.getByLabel('Kondisi pada').selectOption({ label: 'Gaji (Rp)' });
   await hl.getByLabel('Syarat').selectOption('ge');
   await hl.getByLabel('Bandingkan dengan').fill('10.000.000');
   await hl.getByLabel('Warna', { exact: true }).selectOption('hijau');
   expect(await axe(page), 'highlight panel a11y').toEqual([]);
   await hl.getByLabel('Bandingkan dengan').press('Enter');
   await expect(table.locator('tr.r-hl--hijau').first()).toBeVisible();
   await expect(page.getByText('Sorot baris: Gaji (Rp) ≥ 10.000.000')).toBeVisible();
   expect(await axe(page), 'highlighted report a11y').toEqual([]);
   await page.screenshot({ path: join(SHOTS, `IR-highlight-${wide ? 1440 : 390}.png`), fullPage: true });

   const sum = page.locator('details.r-ir-filter').filter({ has: page.locator('summary', { hasText: 'Ringkasan' }) });
   await sum.locator('summary').click();
   await sum.getByLabel('Ringkas per').selectOption({ label: 'Departemen' });
   await sum.getByLabel('Ukuran').selectOption('sum');
   await sum.getByLabel('Yang dihitung').selectOption({ label: 'Gaji (Rp)' });
   await sum.getByLabel('Tampilkan sebagai').selectOption('bar');
   await sum.getByRole('button', { name: 'Tampilkan' }).click();
   await expect(page.getByRole('heading', { name: 'Jumlah Gaji (Rp) per Departemen' })).toBeVisible();
   await expect(page.locator('.r-chart-bars__row').first()).toBeVisible();
   expect(await page.locator('.r-chart-bars__row').count()).toBeGreaterThanOrEqual(4);  // other tests may add a group
   await expect(table).toHaveCount(0);
   expect(await axe(page), 'summary chart a11y').toEqual([]);
   await page.screenshot({ path: join(SHOTS, `IR-summary-${wide ? 1440 : 390}.png`), fullPage: true });

   await page.getByRole('link', { name: 'Kembali ke baris laporan', exact: true }).click();
   await expect(table).toBeVisible();
   await page.getByRole('link', { name: /^Hapus Sorot baris/ }).click();
   await expect(table.locator('tr.r-hl')).toHaveCount(0);
});

test('IR-H2 a chart of a date minimum is refused with the reason', async ({ page }) => {
   await login(page, E2E.user3);
   const sum = page.locator('details.r-ir-filter').filter({ has: page.locator('summary', { hasText: 'Ringkasan' }) });
   await sum.locator('summary').click();
   await sum.getByLabel('Ukuran').selectOption('min');
   await sum.getByLabel('Yang dihitung').selectOption({ label: 'Tanggal masuk' });
   await sum.getByLabel('Tampilkan sebagai').selectOption('pie');
   await sum.getByRole('button', { name: 'Tampilkan' }).click();
   await expect(page.getByText('Grafik membutuhkan angka; minimum Tanggal masuk hanya bisa ditampilkan sebagai tabel.')).toBeVisible();
});
