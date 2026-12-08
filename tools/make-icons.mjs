// Renders icons/icon.svg to PNG files with headless Edge (Playwright).
// Usage: node tools/make-icons.mjs
import { chromium } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const svg = await readFile(join(root, 'icons', 'icon.svg'), 'utf8');
const targets = [
  ['icon-192.png', 192, 1],
  ['icon-512.png', 512, 1],
  ['apple-touch-icon.png', 180, 1],
  ['icon-maskable-512.png', 512, 0.8], // content shrunk into the safe zone
];
const browser = await chromium.launch({ channel: 'msedge' });
try {
  for (const [name, size, scale] of targets) {
    const page = await browser.newPage({ viewport: { width: size, height: size } });
    const inner = Math.round(size * scale);
    await page.setContent(`<html><body style="margin:0;background:#0f172a;display:grid;place-items:center;width:${size}px;height:${size}px">
      <div style="width:${inner}px;height:${inner}px">${svg.replace('<svg ', `<svg width="${inner}" height="${inner}" `)}</div></body></html>`);
    await page.screenshot({ path: join(root, 'icons', name), omitBackground: false });
    await page.close();
  }
} finally {
  await browser.close();
}
console.log('icons done');
