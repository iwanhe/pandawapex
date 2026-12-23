import { join } from 'node:path';
import type { Browser, Page } from '@playwright/test';
import { axe, expect, login, test } from './fixtures.ts';
import { E2E } from './env.ts';

// Paket B builder: Page Designer → Tata letak (drag, resize, step buttons) and page locks between developers.
// App "tata" (e2e/layout-app.yaml): pages 1–2 for the layout (one per viewport), pages 3–4 for locks.
const SHOTS = join(import.meta.dirname, '../replica/clone-screens');

async function builder(page: Page, user = 'admin') {
   await page.goto('/builder/login');
   await page.getByLabel('Workspace').fill(E2E.ws);
   await page.getByLabel('Nama pengguna').fill(user);
   await page.getByLabel('Kata sandi').fill(E2E.password);
   await page.getByRole('button', { name: 'Masuk', exact: true }).click();
   await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}
const rowKeys = (page: Page) => page.locator('[data-layout-row]').evaluateAll(rows =>
   rows.map(r => [...r.querySelectorAll(':scope > [data-layout-box]')].map(b => (b as HTMLElement).dataset.key)));
const span = (page: Page, key: string) => page.locator(`[data-layout-box][data-key="${key}"]`).getAttribute('data-span');
const saved = (page: Page) => expect(page.getByRole('status').filter({ hasText: 'Tata letak disimpan' })).toBeVisible();

test('LAYOUT-H1 keyboard steps, then drag and resize with the pointer; every change saved; axe', async ({ page }, info) => {
   const wide = info.project.name !== 'mobile';
   const no = wide ? 1 : 2;
   await builder(page);
   await page.goto(`/builder/apps/tata/pages/${no}`);
   await page.getByRole('link', { name: 'Tata letak', exact: true }).click();
   await expect(page.getByRole('heading', { name: `Tata letak halaman ${no}: Dasbor uji ${no}`, level: 1 })).toBeVisible();
   expect(await rowKeys(page)).toEqual([['r:ringkasan', 'r:pengumuman'], ['r:saring']]);

   // keyboard: one step with Enter; the focus comes back to the same button after the save
   const back = page.getByRole('button', { name: 'Pindahkan Pengumuman ke sebelumnya' });
   await back.focus();
   await page.keyboard.press('Enter');
   await saved(page);
   expect(await rowKeys(page)).toEqual([['r:pengumuman', 'r:ringkasan'], ['r:saring']]);
   await expect(page.getByRole('button', { name: 'Pindahkan Pengumuman ke sebelumnya' })).toBeDisabled();
   const wider = page.getByRole('button', { name: /^Lebarkan Pengumuman/ });
   await wider.focus();
   await page.keyboard.press('Enter');
   await saved(page);
   await expect(page.getByRole('button', { name: /^Lebarkan Pengumuman \(sekarang 5 dari 12/ })).toBeFocused();
   expect(await span(page, 'r:pengumuman')).toBe('5');
   // items inside their region
   await page.getByRole('button', { name: `Pindahkan P${no}_KOTA ke sebelumnya` }).click();
   await saved(page);
   await expect(page.locator(`[data-layout-items="saring"] > [data-layout-box]`).first()).toHaveAttribute('data-key', `i:P${no}_KOTA`);
   expect(await axe(page), 'layout a11y').toEqual([]);

   if (wide) {
      // drag "Saringan" by its handle onto the right half of "Pengumuman": it joins the first row
      const grip = page.locator('[data-layout-box][data-key="r:saring"] > .r-layout__head [data-layout-grip]');
      const target = await page.locator('[data-layout-box][data-key="r:pengumuman"]').boundingBox();
      const g = await grip.boundingBox();
      await page.mouse.move(g!.x + g!.width / 2, g!.y + g!.height / 2);
      await page.mouse.down();
      await page.mouse.move(target!.x + target!.width * 0.75, target!.y + 20, { steps: 8 });
      await expect(page.locator('[data-layout-box][data-key="r:pengumuman"]')).toHaveClass(/r-layout__box--drop-after/);
      await page.mouse.up();
      await saved(page);
      expect(await rowKeys(page)).toEqual([['r:pengumuman', 'r:saring', 'r:ringkasan']]);
      await expect(page.getByText('Baris ini memakai 25 dari 12 kolom')).toBeVisible();

      // resize "Ringkasan" from 8 to about 6 columns by dragging its right edge to the left
      const box = page.locator('[data-layout-box][data-key="r:ringkasan"]');
      const handle = box.locator(':scope > [data-layout-resize]');
      const h = await handle.boundingBox();
      const row = await page.locator('[data-layout-row]').first().boundingBox();
      await page.mouse.move(h!.x + h!.width / 2, h!.y + h!.height / 2);
      await page.mouse.down();
      await page.mouse.move(h!.x + h!.width / 2 - (row!.width / 12) * 2, h!.y + h!.height / 2, { steps: 6 });
      await expect(box.locator('[data-layout-span]').first()).toHaveText('6/12');
      await page.mouse.up();
      await saved(page);
      expect(await span(page, 'r:ringkasan')).toBe('6');

      // Escape during a drag puts everything back and saves nothing
      const g2 = await page.locator('[data-layout-box][data-key="r:pengumuman"] > .r-layout__head [data-layout-grip]').boundingBox();
      await page.mouse.move(g2!.x + 4, g2!.y + 4);
      await page.mouse.down();
      await page.mouse.move(g2!.x + 300, g2!.y + 120, { steps: 5 });
      await page.keyboard.press('Escape');
      await page.mouse.up();
      expect(await rowKeys(page)).toEqual([['r:pengumuman', 'r:saring', 'r:ringkasan']]);
   } else {
      // no resize handle on a phone; the buttons are there
      await expect(page.locator('[data-layout-resize]').first()).toBeHidden();
   }
   await page.screenshot({ path: join(SHOTS, `LAYOUT-${wide ? 1440 : 390}.png`), fullPage: true });

   // the application shows the new layout
   await login(page, E2E.user, E2E.password, `/r/${E2E.ws}/tata/${no}`);
   const order = await page.locator('.r-region[id]').evaluateAll(s => s.map(x => x.id));
   expect(order.slice(0, 3)).toEqual(wide ? ['pengumuman', 'saring', 'ringkasan'] : ['pengumuman', 'ringkasan', 'saring']);
});

async function second(browser: Browser, user: string) {
   const ctx = await browser.newContext({ locale: 'id-ID' });
   const p = await ctx.newPage();
   await builder(p, user);
   return { ctx, p };
}

test('LOCK-H1 a developer locks a page; another sees it read-only; the lock is released; axe', async ({ page, browser }, info) => {
   const wide = info.project.name !== 'mobile';
   const no = wide ? 3 : 4;
   const { ctx, p: budi } = await second(browser, 'budi');
   try {
      await budi.goto(`/builder/apps/tata/pages/${no}`);
      await budi.getByLabel('Catatan kunci').fill('mengatur ulang saringan');
      await budi.getByRole('button', { name: 'Kunci halaman' }).press('Enter');
      await expect(budi.getByRole('status').filter({ hasText: `Halaman ${no} dikunci` })).toBeVisible();
      await expect(budi.getByText(/Dikunci Anda sejak/)).toBeVisible();

      await builder(page);
      await page.goto('/builder/apps/tata');
      await expect(page.getByRole('row', { name: new RegExp(`Dasbor uji ${no}`) })).toContainText('Dikunci budi');
      await page.goto(`/builder/apps/tata/pages/${no}`);
      await expect(page.getByRole('status').filter({ hasText: 'Halaman ini dikunci oleh budi' })).toContainText('mengatur ulang saringan');
      await expect(page.locator('.r-region__footer').getByRole('button', { name: 'Simpan', exact: true })).toBeDisabled();
      await expect(page.getByRole('textbox', { name: /^Judul/ })).toBeDisabled();
      await page.getByRole('link', { name: 'Tata letak', exact: true }).click();
      await expect(page.getByRole('button', { name: /^Pindahkan/ })).toHaveCount(0);
      expect(await axe(page), 'locked page a11y').toEqual([]);
      await page.screenshot({ path: join(SHOTS, `LOCK-${wide ? 1440 : 390}.png`), fullPage: true });

      // budi is done: released, the page is editable again
      await budi.getByRole('button', { name: 'Buka kunci' }).click();
      await expect(budi.getByRole('status').filter({ hasText: `Kunci halaman ${no} dibuka` })).toBeVisible();
      await page.reload();
      await expect(page.getByRole('button', { name: 'Kunci halaman' })).toBeVisible();
      await expect(page.getByRole('button', { name: /^Pindahkan Ringkasan ke sesudahnya/ })).toBeEnabled();
   } finally {
      await ctx.close();
   }
});
