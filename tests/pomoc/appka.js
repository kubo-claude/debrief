// Společné pro testy v prohlížeči: zachycené sdílení.
import { expect, test as base } from '@playwright/test';
import { stranka } from './data.js';

export const ODKAZ = 'https://debrief.example/r01/';

export const test = base.extend({
  page: async ({ context }, use) => {
    // sdílení projde jen přímo z klepnutí, stejně přísně jako na iOS
    await context.addInitScript(() => {
      let klepnuti = false;
      window.addEventListener('click', () => { klepnuti = true; }, true);
      window.addEventListener('click', () => { klepnuti = false; });
      window.sdileno = [];
      navigator.canShare = () => true;
      navigator.share = async ({ files }) => {
        if (!klepnuti) { window.sdileniOdmitnuto = true; throw new DOMException('no tap', 'NotAllowedError'); }
        window.sdileno.push({ name: files[0].name, text: await files[0].text() });
      };
    });
    const page = await context.newPage();
    hlidejChyby(page);
    await use(page);
    for (const p of context.pages()) expect(p.chyby || []).toEqual([]);
  },
});
export { expect };

export function hlidejChyby(page) {
  page.chyby = [];
  page.on('pageerror', (e) => page.chyby.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_/.test(m.text())) page.chyby.push(m.text()); });
}

export async function nastav(page, { name = 'Testovič', code = 'TES', engineer = 'Engineer' } = {}) {
  await page.goto('./#/settings');
  await page.locator('[data-profile="name"]').fill(name);
  await page.locator('[data-profile="code"]').fill(code);
  await page.locator('[data-profile="engineer"]').fill(engineer);
}

export async function vloz(page, text) {
  await page.goto('./#/new');
  await page.evaluate((t) => navigator.clipboard.writeText(t), text);
  await page.getByRole('button', { name: 'Paste', exact: true }).click();
}

export async function zavod(page, text = stranka()) {
  await vloz(page, text);
  await page.getByRole('button', { name: 'Save event' }).click();
  await expect(page.locator('.event-name')).toBeVisible();
}

export async function dalsiJizda(page) {
  await page.getByRole('button', { name: 'Next run' }).click();
  await page.getByRole('button', { name: 'Start' }).click();
  await expect(page.locator('#comment')).toBeVisible();
}

export const telefon = (page) => page.viewportSize().width < 600;

/** Nastaví fázi klepnutím: na iPadu na políčko, na iPhonu tlačítky − a +. */
export async function faze(page, nazev, v) {
  if (telefon(page)) for (let i = 0; i < Math.abs(v); i++) await page.getByRole('button', { name: `${nazev} ${v < 0 ? 'minus' : 'plus'}` }).click();
  else await page.getByRole('radiogroup', { name: nazev, exact: true }).getByRole('radio').nth(v + 6).click();
}

export const kZatacce = async (page, n) => page.locator(`#map g[data-corner="${n}"] circle`).click();
export const keKontrole = (page) => page.locator('.top a.pri').click();
