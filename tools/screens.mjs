// Screenshots for a visual check: node tools/screens.mjs <outDir>  (server must run: npm start)
import { chromium } from '@playwright/test';
const out = process.argv[2] || '.';
const browser = await chromium.launch({ channel: 'msedge' });
try {
  for (const scheme of ['light', 'dark']) {
    const page = await browser.newPage({ viewport: { width: 1024, height: 1366 }, colorScheme: scheme, hasTouch: true });
    await page.goto('http://localhost:4173/debrief/');
    await page.getByRole('button', { name: '+ New run' }).click();
    await page.getByTestId('track-select').selectOption('portimao');
    await page.getByRole('group', { name: 'Overall' }).getByRole('button', { name: '7', exact: true }).click();
    await page.getByRole('group', { name: 'Balance Entry' }).getByRole('button', { name: 'Understeer' }).click();
    await page.locator('details[data-corner="3"] summary').click();
    await page.screenshot({ path: `${out}/edit-${scheme}.png`, fullPage: true });
    await page.goto('http://localhost:4173/debrief/#/');
    await page.screenshot({ path: `${out}/list-${scheme}.png` });
    await page.close();
  }
} finally { await browser.close(); }
