import { join } from 'node:path';
import { APP, axe, expect, login, test } from './fixtures.ts';
import { E2E } from './env.ts';

// Paket B: translations. The emp example is in Indonesian with English translations. A user switches language in the
// header (keyboard), a browser asking for English gets English before signing in, and the builder lists the texts.
const SHOTS = join(import.meta.dirname, '../replica/clone-screens');

test('I18N-H1 switch to English and back with the keyboard; the choice is kept; axe', async ({ page }, info) => {
   const wide = info.project.name !== 'mobile';
   await login(page, E2E.user, E2E.password, `${APP}/10`);
   await expect(page.locator('html')).toHaveAttribute('lang', 'id');
   const langs = page.getByRole('navigation', { name: 'Bahasa / Language' });
   await expect(langs.getByRole('link', { name: 'ID' })).toHaveAttribute('aria-current', 'true');

   await langs.getByRole('link', { name: 'EN' }).focus();
   await page.keyboard.press('Enter');
   await expect(page).toHaveURL(new RegExp(`${APP}/10$`));
   await expect(page.locator('html')).toHaveAttribute('lang', 'en');
   await expect(page.getByRole('heading', { name: 'Employee directory', level: 1 })).toBeVisible();
   await expect(page.getByRole('searchbox', { name: 'Search Employee directory' })).toBeVisible();
   await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
   await expect(langs.getByRole('link', { name: 'EN' })).toHaveAttribute('aria-current', 'true');
   expect(await axe(page), 'english page a11y').toEqual([]);
   await page.screenshot({ path: join(SHOTS, `I18N-en-${wide ? 1440 : 390}.png`), fullPage: true });

   // kept on the next page; the menu in English
   await page.goto(`${APP}/5`);
   await expect(page.getByRole('heading', { name: 'Summary', level: 1 })).toBeVisible();
   await expect(page.getByRole('tab', { name: 'Longest serving' })).toBeVisible();

   await page.getByRole('navigation', { name: 'Bahasa / Language' }).getByRole('link', { name: 'ID' }).click();
   await expect(page.getByRole('heading', { name: 'Ringkasan', level: 1 })).toBeVisible();
   await expect(page.locator('html')).toHaveAttribute('lang', 'id');
});

test('I18N-H2 a browser asking for English gets the login page in English', async ({ browser }) => {
   const ctx = await browser.newContext({ locale: 'en-US' });
   const page = await ctx.newPage();
   try {
      await page.goto(`${APP}/1`);
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
      await expect(page.getByText('Employee Data')).toBeVisible();
      await expect(page.getByRole('navigation', { name: 'Bahasa / Language' }).getByRole('link', { name: 'EN' })).toHaveAttribute('aria-current', 'true');
   } finally {
      await ctx.close();
   }
});

test('I18N-H3 built-in texts in English: grid toolbar, row buttons, save status, the unsaved-changes question', async ({ page, db }) => {
   const nama = `Grid EN ${test.info().project.name}-${Date.now().toString(36)}`;
   await db.query(`insert into ${E2E.schema}.karyawan (nama, gaji, jabatan) values ($1, 1000000, 'Awal')`, [nama]);
   await login(page, E2E.user, E2E.password, `${APP}/6`);
   await page.getByRole('navigation', { name: 'Bahasa / Language' }).getByRole('link', { name: 'EN' }).click();
   await expect(page.locator('html')).toHaveAttribute('lang', 'en');
   await page.getByRole('searchbox', { name: 'Search Employees' }).fill(nama);
   await page.getByRole('button', { name: 'Search', exact: true }).click();
   const grid = page.getByRole('grid', { name: 'Employees' });
   await expect(grid.getByRole('row')).toHaveCount(2);
   await expect(page.getByRole('button', { name: 'Add row' })).toBeVisible();
   const save = page.getByRole('button', { name: 'Save', exact: true });
   await expect(save).toBeDisabled();
   const del = grid.getByRole('button', { name: /^Delete row / });
   await del.click();
   await expect(grid.getByRole('button', { name: /^Undo deleting row / })).toHaveText('Undo delete');
   await grid.getByRole('button', { name: /^Undo deleting row / }).click();
   // a change, then leaving: the question is in English
   await grid.getByRole('gridcell', { name: 'Awal' }).dblclick();
   await page.getByRole('textbox', { name: /^Position, row \d+$/ }).fill('Analyst');
   await page.keyboard.press('Enter');
   let asked = '';
   page.once('dialog', d => { asked = d.message(); void d.dismiss(); });
   await page.getByRole('button', { name: 'Search', exact: true }).click();
   expect(asked).toBe('The grid has unsaved changes that will be lost. Continue?');
   await save.click();
   await expect(page.getByRole('status').filter({ hasText: '1 row saved (1 changed).' })).toBeVisible();
   expect((await db.query(`select jabatan from ${E2E.schema}.karyawan where nama = $1`, [nama])).rows[0].jabatan).toBe('Analyst');
   expect(await axe(page), 'english grid a11y').toEqual([]);
   // leave no row behind: lists of employees in other tests show the first page only
   await db.query(`delete from ${E2E.schema}.karyawan where nama = $1`, [nama]);
});

test('I18N-B1 builder: Terjemahan lists the texts with their English, progress shown; axe', async ({ page }, info) => {
   const wide = info.project.name !== 'mobile';
   await page.goto('/builder/login');
   await page.getByLabel('Workspace').fill(E2E.ws);
   await page.getByLabel('Nama pengguna').fill('admin');
   await page.getByLabel('Kata sandi').fill(E2E.password);
   await page.getByRole('button', { name: 'Masuk', exact: true }).click();
   await page.goto('/builder/apps/emp');
   await page.getByRole('link', { name: 'Terjemahan' }).click();
   await expect(page.getByRole('heading', { name: 'Terjemahan', level: 1 })).toBeVisible();
   await expect(page.getByRole('progressbar')).toBeVisible();
   await expect(page.getByRole('textbox', { name: 'Data Karyawan', exact: true })).toHaveValue('Employee Data');
   expect(await axe(page), 'translations page a11y').toEqual([]);
   await page.screenshot({ path: join(SHOTS, `I18N-builder-${wide ? 1440 : 390}.png`) });
});
