import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => { window.__printed = 0; window.print = () => { window.__printed++; }; });
  page.on('pageerror', (err) => { throw err; });
});

async function newRun(page) {
  await page.goto('./');
  await page.getByRole('button', { name: '+ New run' }).click();
  await expect(page.locator('#edit')).toBeVisible();
}

async function waitSaved(page) {
  await expect(page.locator('#save-status')).toHaveText('Saved');
}

test('create, edit, persist, copy text, print', async ({ page }) => {
  await newRun(page);
  await page.getByLabel('Event').fill('Rookie Test');
  await page.getByTestId('track-select').selectOption('portimao');
  await page.getByLabel('Car').fill('Ligier JS P320 (LMP3)');
  await page.getByRole('group', { name: 'Session' }).getByRole('button', { name: 'Practice' }).click();
  await page.getByRole('button', { name: 'Laps plus' }).click();
  await page.getByRole('button', { name: 'Laps plus' }).click();
  await page.getByPlaceholder('1:42.345').fill('1:44.5');
  await page.getByRole('group', { name: 'Overall' }).getByRole('button', { name: '8', exact: true }).click();
  await page.getByRole('group', { name: 'Balance Entry' }).getByRole('button', { name: 'Understeer' }).click();
  await page.getByLabel('What to improve').fill('Brake later into T1');
  const t5 = page.locator('details[data-corner="5"]');
  await t5.locator('summary').click();
  await t5.getByRole('button', { name: 'Oversteer' }).click();
  await t5.getByRole('button', { name: '⏱ Lost time here' }).click();
  await t5.getByLabel('Note').fill('snap on exit');
  await waitSaved(page);
  await expect(t5.locator('.corner-sum')).toContainText('Oversteer · Lost time · ✎');

  // reload: everything is still there
  await page.reload();
  await expect(page.getByLabel('Event')).toHaveValue('Rookie Test');
  await expect(page.getByPlaceholder('1:42.345')).toHaveValue('1:44.500');
  await expect(page.locator('#f-laps')).toHaveValue('2');
  await expect(page.getByRole('group', { name: 'Overall' }).getByRole('button', { name: '8', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('details[data-corner="5"].lost')).toHaveCount(1);

  await page.getByRole('button', { name: 'Copy as text' }).click();
  await expect(page.locator('#toast')).toContainText('Copied');
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toContain('Portimão (Algarve) – Practice Run 1');
  expect(text).toContain('Best lap: 1:44.500');
  expect(text).toContain('Balance: Entry Understeer');
  expect(text).toContain('- T5: Oversteer – LOST TIME – snap on exit');

  await page.getByRole('button', { name: 'Print / PDF' }).click();
  await expect.poll(() => page.evaluate(() => window.__printed)).toBe(1);
  await expect(page.locator('#print-report h1')).toContainText('Portimão');

  await page.getByTestId('done').click();
  await expect(page.getByTestId('list').locator('.card')).toHaveCount(1);
  await expect(page.getByTestId('list')).toContainText('1:44.500');
  await expect(page.getByTestId('backup-banner')).toBeVisible();
});

test('invalid lap time is flagged and not saved', async ({ page }) => {
  await newRun(page);
  const lap = page.getByPlaceholder('1:42.345');
  await lap.fill('1:99');
  await expect(lap).toHaveAttribute('aria-invalid', 'true');
  await lap.fill('1:39.9');
  await expect(lap).not.toHaveAttribute('aria-invalid', 'true');
});

test('next run duplicates context, filters work, delete', async ({ page }) => {
  await newRun(page);
  await page.getByLabel('Event').fill('Event A');
  await page.getByTestId('track-select').selectOption('most');
  await page.getByLabel('Car').fill('GT4');
  await waitSaved(page);
  await page.getByRole('button', { name: /^Next run/ }).click();
  await expect(page.locator('#f-run')).toHaveValue('2');
  await expect(page.getByLabel('Event')).toHaveValue('Event A');
  await expect(page.getByTestId('track-select')).toHaveValue('most');
  await page.getByTestId('track-select').selectOption('brno');
  await waitSaved(page);
  await page.getByTestId('done').click();
  await expect(page.getByTestId('list').locator('.card')).toHaveCount(2);

  await page.getByLabel('Track', { exact: true }).selectOption({ label: 'Autodrom Most' });
  await expect(page.getByTestId('list').locator('.card')).toHaveCount(1);
  await page.getByLabel('Track', { exact: true }).selectOption('');
  await expect(page.getByTestId('list').locator('.card')).toHaveCount(2);

  // quick "Next run" from the list
  await page.getByTestId('next-run').click();
  await expect(page.locator('#f-run')).toHaveValue('3');
  await page.getByRole('button', { name: 'Delete this debrief' }).click();
  await page.locator('#confirm-ok').click();
  await expect(page.getByTestId('list').locator('.card')).toHaveCount(2);
});

test('export and import backup', async ({ page }) => {
  await newRun(page);
  await page.getByLabel('Event').fill('Backup test');
  await page.getByLabel('What went well').fill('Good rhythm');
  await waitSaved(page);
  await page.goto('./#/backup');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-download').click()]);
  expect(download.suggestedFilename()).toMatch(/^debrief-backup-\d{4}-\d{2}-\d{2}-\d{4}\.json$/);
  const path = await download.path();
  const data = JSON.parse(await readFile(path, 'utf8'));
  expect(data.app).toBe('debrief');
  expect(data.debriefs).toHaveLength(1);
  await expect(page.getByTestId('last-export')).not.toHaveText('never');

  // wipe the database, then restore from the file
  await page.evaluate(() => new Promise((res) => {
    const r = indexedDB.open('debrief');
    r.onsuccess = () => { const tx = r.result.transaction('debriefs', 'readwrite'); tx.objectStore('debriefs').clear(); tx.oncomplete = () => { r.result.close(); res(); }; };
  }));
  await page.reload();
  await page.goto('./#/');
  await expect(page.getByTestId('list').locator('.card')).toHaveCount(0);
  await page.goto('./#/backup');
  await page.getByTestId('import-file').setInputFiles(path);
  await expect(page.locator('#confirm-text')).toContainText('1 new');
  await page.locator('#confirm-ok').click();
  await expect(page.getByTestId('list').locator('.card')).toHaveCount(1);
  await expect(page.getByTestId('list')).toContainText('Backup test');

  // importing the same file again changes nothing
  await page.goto('./#/backup');
  await page.getByTestId('import-file').setInputFiles(path);
  await expect(page.locator('#confirm-text')).toContainText('0 new, 0 updated, 1 unchanged');
  await page.locator('#confirm-ok').click();
  await expect(page.getByTestId('list').locator('.card')).toHaveCount(1);
});

test('import rejects a foreign file and escapes hostile content', async ({ page }) => {
  await page.goto('./#/backup');
  await page.getByTestId('import-file').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"hello":1}') });
  await expect(page.locator('#toast')).toContainText('not a Debrief backup');

  const evil = {
    app: 'debrief', schemaVersion: 1, tracks: [],
    debriefs: [{ id: 'evil', trackName: '<img src=x onerror="window.__xss=1">', trackId: 'spa', event: '<b>x</b>',
      overall: '<img src=x onerror="window.__xss=1">', corners: { '1" onmouseover="x': { note: 'n' }, 1: { note: '<script>window.__xss=1</script>' } } }],
  };
  await page.getByTestId('import-file').setInputFiles({ name: 'e.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(evil)) });
  await page.locator('#confirm-ok').click();
  await expect(page.getByTestId('list').locator('.card')).toHaveCount(1);
  await page.getByTestId('list').locator('.card').click();
  await page.locator('details[data-corner="1"] summary').click();
  expect(await page.evaluate(() => window.__xss)).toBeUndefined();
  await expect(page.locator('details[data-corner="1"] textarea')).toHaveValue('<script>window.__xss=1</script>');
});

test('works offline after first visit', async ({ page, context }) => {
  await newRun(page);
  await page.getByLabel('Event').fill('Offline test');
  await waitSaved(page);
  await page.goto('./');
  await expect(page.locator('.foot')).toContainText('Ready offline');
  await page.reload(); // now controlled by the service worker
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByTestId('list')).toContainText('Offline test');
  await page.getByRole('button', { name: '+ New run' }).click();
  await expect(page.locator('#edit')).toBeVisible();
  await page.getByLabel('Event').fill('Made offline');
  await waitSaved(page);
  await page.goto('./#/');
  await expect(page.getByTestId('list').locator('.card')).toHaveCount(2);
  await context.setOffline(false);
});

test('tracks: edit corners and add custom track', async ({ page }) => {
  await page.goto('./#/tracks');
  await page.getByRole('link', { name: /Portimão/ }).click();
  await page.locator('textarea[name="corners"]').fill('1 Primeira\n2\n3');
  await page.getByRole('button', { name: 'Save track' }).click();
  await expect(page.getByRole('link', { name: /Portimão/ })).toContainText('3 corners · edited');

  await page.getByRole('link', { name: '+ Add track' }).click();
  await page.locator('input[name="name"]').fill('Test Ring');
  await page.locator('textarea[name="corners"]').fill('8');
  await page.getByRole('button', { name: 'Save track' }).click();
  await expect(page.getByRole('link', { name: /Test Ring/ })).toContainText('8 corners · custom');

  await newRun(page);
  await page.getByTestId('track-select').selectOption('portimao');
  await expect(page.locator('details[data-corner]')).toHaveCount(3);
  await expect(page.locator('details[data-corner="1"] .corner-name')).toHaveText('T1 Primeira');
  await page.getByTestId('track-select').selectOption('test-ring');
  await expect(page.locator('details[data-corner]')).toHaveCount(8);
});
