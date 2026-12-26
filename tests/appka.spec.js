import { buildFile } from '../js/format.js';
import { validateTrackdef } from '../js/trackdef.js';
import { staraTrat, staryZaznam, stranka, trackdef } from './pomoc/data.js';
import { dalsiJizda, expect, faze, hlidejChyby, kZatacce, keKontrole, nastav, ODKAZ, telefon, test, vloz, zavod } from './pomoc/appka.js';

const def = validateTrackdef(trackdef());
const dnes = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const hodnoceni = {
  3: { anbremsen: -2, traktion: 1, balance: -1, comment: 'Zadek "ujíždí" 😀\npozdě na plyn' },
  5: { mitte: 6, balance: 2 },
};
const souborJizdy = (session, run) => buildFile(def, { event: '2031_R01_Example', session, run, driver: { listed: false, name: 'Testovič', code: 'TES' }, car: '77', date: dnes() }, hodnoceni);

async function vypln(page) {
  await kZatacce(page, 3);
  await expect(page.locator('#corner h1')).toHaveText('Corner 3');
  await faze(page, 'Braking', -2);
  await faze(page, 'Traction', 1);
  await page.locator('[data-balance="-1"]').click();
  await page.locator('#comment').fill(hodnoceni[3].comment);
  await page.locator('.next').click();
  await page.locator('.next').click();
  await expect(page.locator('#corner h1')).toHaveText('Corner 5');
  await faze(page, 'Mid-corner', 6);
  await page.locator('[data-balance="2"]').click();
}
/** Jízda i její číslo podle toho, co appka předvyplnila (záleží na denní době). */
async function cekanySoubor(page) {
  const name = await page.getByTestId('file').textContent();
  const s = def.sessions.find((x) => name.includes(`_${x.file}`));
  return souborJizdy(s, /-run(\d+)/.exec(name)?.[1] || '');
}

/** Založí databázi verze 1.0.0 dřív, než se appka poprvé spustí. */
async function staraDatabaze(page, zaznamy, trate) {
  await page.goto('./icons/icon.svg'); // stejný web, ale appka ještě neběží
  await page.evaluate(([zaznamy, trate]) => new Promise((resolve, reject) => {
    const req = indexedDB.open('debrief', 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('debriefs', { keyPath: 'id' });
      req.result.createObjectStore('tracks', { keyPath: 'id' });
      req.result.createObjectStore('meta');
    };
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const t = req.result.transaction(['debriefs', 'tracks'], 'readwrite');
      zaznamy.forEach((x) => t.objectStore('debriefs').put(x)); trate.forEach((x) => t.objectStore('tracks').put(x));
      t.oncomplete = () => { req.result.close(); resolve(); };
    };
  }), [zaznamy, trate]);
}
const ulozene = (page) => page.evaluate(() => new Promise((r) => { const q = indexedDB.open('debrief'); q.onsuccess = () => { q.result.transaction('debriefs').objectStore('debriefs').getAll().onsuccess = (e) => { q.result.close(); r(e.target.result); }; }; }));

test('celá cesta: závod, vyplnit, zavřít, offline otevřít, zkontrolovat, sdílet offline, další jízda prázdná', async ({ page, context }) => {
  await nastav(page);
  await vloz(page, stranka());
  await expect(page.getByTestId('found')).toContainText('Example Ring · GP · 15 corners');
  await expect(page.getByTestId('found')).toContainText('Testovič · TES');
  await page.getByRole('button', { name: 'Save event' }).click();
  await expect(page.locator('#offline')).toHaveText('Ready offline');
  await dalsiJizda(page);
  await vypln(page);
  await page.locator('#comment').fill('zahodit');
  await page.locator('#comment').fill('');
  await page.close(); // hned po psaní, bez čekání na uložení

  await context.setOffline(true);
  const p = await context.newPage();
  hlidejChyby(p);
  await p.goto('./');
  await expect(p.getByTestId('runs')).toContainText('2 of 15 corners filled');
  await expect(p.getByTestId('runs')).toContainText('Draft');
  await p.getByTestId('runs').locator('a').first().click();
  await expect(p.locator('#corner h1')).toHaveText('Corner 5');
  await kZatacce(p, 3);
  await expect(p.locator('#comment')).toHaveValue(hodnoceni[3].comment);
  await keKontrole(p);
  await expect(p.locator('.table')).toContainText('13 empty corners are sent as zeros');
  await expect(p.locator('a.tr')).toHaveCount(2);

  const cekany = await cekanySoubor(p);
  await expect(p.getByTestId('file')).toHaveText(cekany.name);
  await expect(p.locator('#send')).toContainText('Opens the share sheet');
  await expect(p.locator('#send')).not.toContainText('Goes straight');
  await p.getByRole('button', { name: 'Send to Engineer' }).click();
  await expect(p.getByTestId('status')).toContainText('Shared');
  expect(await p.evaluate(() => window.sdileno)).toEqual([cekany]);

  await p.goto('./#/');
  await expect(p.getByTestId('runs')).toContainText(/Shared \d\d:\d\d/);
  await dalsiJizda(p);
  await expect(p.locator('#map .done')).toHaveCount(0);
  await expect(p.locator('#comment')).toHaveValue('');
  await keKontrole(p);
  await expect(p.locator('.table')).toContainText('Nothing is filled yet');
  await expect(p.getByTestId('file')).not.toHaveText(cekany.name);
  expect(p.chyby).toEqual([]);
});

test('bez služby: tlačítko rovnou sdílí správný soubor, stažení je stejné', async ({ page }) => {
  await nastav(page);
  await zavod(page);
  await dalsiJizda(page);
  await vypln(page);
  await keKontrole(page);
  const cekany = await cekanySoubor(page);
  const [stazeni] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download the file' }).click()]);
  expect(stazeni.suggestedFilename()).toBe(cekany.name);
  await page.getByRole('button', { name: 'Send to Engineer' }).click();
  await expect(page.getByTestId('status')).toContainText('Shared');
  expect(await page.evaluate(() => window.sdileno)).toEqual([cekany]);
});

test('staré záznamy z verze 1 přežijí a jdou přečíst', async ({ page }) => {
  await staraDatabaze(page, [staryZaznam()], [staraTrat()]);
  await page.goto('./');
  await page.getByRole('link', { name: /Older notes/ }).click();
  await page.getByTestId('old').locator('a').click();
  await expect(page.getByTestId('old-text')).toContainText('T3 Vlásenka: Understeer (entry) – LOST TIME');
  await expect(page.getByTestId('old-text')).toContainText('Brzdy <b>dobré</b>');
  await nastav(page);
  await zavod(page);
  const zustalo = await ulozene(page);
  expect(zustalo).toEqual([staryZaznam()]);
});

test('vadný starý záznam a trať nezastaví start, napíše se to a v zařízení zůstanou', async ({ page }) => {
  const vadny = { ...staryZaznam('vadny'), corners: { 1: { balance: 'Understeer', phase: { toString: 1, valueOf: 1 } } } };
  await staraDatabaze(page, [vadny, staryZaznam('dobry')], [{ ...staraTrat(), corners: [null] }]);
  await page.goto('./');
  await expect(page.getByTestId('old-skipped')).toHaveText('1 older note could not be read, so it is not shown. Nothing was deleted from this device.');
  await page.getByRole('link', { name: /Older notes/ }).click();
  await expect(page.getByTestId('old').locator('a')).toHaveCount(1);
  await expect(page.getByTestId('old-skipped')).toBeVisible();
  expect(await ulozene(page)).toEqual([staryZaznam('dobry'), vadny]);
});

test('import poškozené zálohy nezablokuje další start', async ({ page }) => {
  await page.goto('./#/settings');
  const zaloha = { app: 'debrief', schemaVersion: 1, debriefs: [{ ...staryZaznam(), corners: { 3: { balance: 'Understeer', phase: { toString: 1, valueOf: 1 }, note: 'zůstane' } } }], tracks: [{ ...staraTrat(), corners: [null] }] };
  await page.locator('#import').setInputFiles({ name: 'z.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(zaloha)) });
  await page.locator('#confirm-ok').click();
  await expect(page.getByRole('link', { name: /Older notes/ })).toBeVisible();
  await page.reload();
  await page.getByRole('link', { name: /Older notes/ }).click();
  await page.getByTestId('old').locator('a').click();
  await expect(page.getByTestId('old-text')).toContainText('zůstane');
});

test('nový závod: soubor, Base64 ze zkratky, výběr jezdce, cizí obsah se nespustí', async ({ page }) => {
  await nastav(page, { name: 'zluty KUN', code: 'XXX' });
  await page.goto('./#/new');
  const zly = trackdef();
  zly.track_name = '<img src=x onerror="window.zle=1">';
  zly.app.drivers.push({ name: '"><script>window.zle=1</script>', code: '<b>' });
  await page.locator('#file').setInputFiles({ name: 'web.html', mimeType: 'text/html', buffer: Buffer.from(stranka(zly)) });
  await expect(page.getByTestId('found')).toContainText('<img src=x');
  await expect(page.getByTestId('found')).toContainText('Žlutý Kůň · KUN');
  await vloz(page, Buffer.from(stranka()).toString('base64'));
  await expect(page.getByTestId('found')).toContainText('Example Ring');
  await page.locator('#file').setInputFiles({ name: 'x.trackdef.json', mimeType: 'application/json', buffer: Buffer.from('{"corners":5}') });
  await expect(page.locator('#found')).toContainText('Not loaded');
  await vloz(page, ODKAZ);
  await expect(page.locator('#found')).toContainText('cannot open links by itself');
  expect(await page.evaluate(() => window.zle)).toBeUndefined();
});

test('trať ručně: varování, že označení trati není ověřené, a mřížka místo mapy', async ({ page }) => {
  await nastav(page);
  await page.goto('./#/new');
  await page.getByRole('button', { name: 'Set up a track by hand' }).click();
  await page.locator('#sheet .list button').first().click();
  await expect(page.getByTestId('found')).toContainText('is a guess');
  await page.getByRole('button', { name: 'Save event' }).click();
  await expect(page.locator('#toast')).toContainText('Fill in the event prefix');
  await page.locator('#n-event').fill('2031_R02_Hand');
  await page.locator('#n-event').blur();
  await page.getByRole('button', { name: 'Save event' }).click();
  await dalsiJizda(page);
  await page.locator('#map button[data-corner="2"]').click();
  await expect(page.locator('#corner h1')).toContainText('Corner 2');
});

test('Clear jde vrátit, úprava a smazání jízdy, záloha', async ({ page }) => {
  await nastav(page);
  await zavod(page);
  await dalsiJizda(page);
  await page.locator('#comment').fill('text');
  await page.getByRole('button', { name: 'Clear' }).click();
  await expect(page.locator('#comment')).toHaveValue('');
  await page.locator('#toast').getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('#comment')).toHaveValue('text');
  await page.locator('button.title').click();
  await page.getByRole('radio', { name: 'Race' }).click();
  await page.locator('#sheet').getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('button.title')).toContainText('Race');
  await page.goto('./#/settings');
  const [z] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download backup' }).click()]);
  const chunks = []; for await (const c of await z.createReadStream()) chunks.push(c);
  const obsah = Buffer.concat(chunks).toString();
  expect(obsah).toContain('"text"');
  await page.goto('./#/');
  await page.getByTestId('runs').locator('a').first().click();
  await page.locator('button.title').click();
  await page.getByRole('button', { name: 'Delete run' }).click();
  await page.locator('#confirm-ok').click();
  await expect(page.getByTestId('runs')).toContainText('No runs yet');
  await page.goto('./#/settings');
  await page.locator('#import').setInputFiles({ name: 'z.json', mimeType: 'application/json', buffer: Buffer.from(obsah) });
  await page.locator('#confirm-ok').click();
  await expect(page.getByTestId('runs')).toContainText('Race');
});

test('nic nepřetéká do šířky a tlačítka jsou dost velká', async ({ page }) => {
  await nastav(page);
  await zavod(page);
  await dalsiJizda(page);
  for (const h of [null, '#/', '#/new', '#/settings']) {
    if (h) await page.goto(`./${h}`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const male = await page.locator('.btn:visible, .c:visible').evaluateAll((l) => l.filter((x) => x.getBoundingClientRect().height < 36).map((x) => x.textContent));
    expect(male).toEqual([]);
  }
  if (!telefon(page)) return;
  await page.goto('./#/');
  await page.getByTestId('runs').locator('a').first().click();
  expect(await page.locator('.corner-nav').evaluate((x) => x.getBoundingClientRect().bottom <= innerHeight)).toBe(true);
});

test('bez nastavené služby appka nevolá nic mimo svoji adresu', async ({ page, context, baseURL }) => {
  const ven = [];
  context.on('request', (r) => { if (/^https?:/.test(r.url()) && new URL(r.url()).origin !== new URL(baseURL).origin) ven.push(r.url()); });
  await nastav(page);
  await expect(page.locator('#s-url')).toHaveValue('');
  await expect(page.locator('#main')).toContainText('Sender');
  await vloz(page, ODKAZ);
  await expect(page.locator('#found')).toContainText('Not loaded');
  expect(ven).toEqual([]);
});

test('pravidla stránky pustí odesílač na adrese .ts.net s portem, cizí adresu ne', async ({ page, context }) => {
  // proti nezměněnému index.html: odpověď vymyslí test, o propuštění ale rozhoduje prohlížeč
  const dosly = [];
  await context.route(/^https?:\/\/(sender|cizi)\./, (route) => {
    dosly.push(new URL(route.request().url()).origin);
    return route.fulfill({ json: { link: true, send: true }, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
  });
  await page.goto('./#/settings');
  await page.locator('#s-url').fill('https://sender.example.ts.net:10007');
  await page.locator('#s-key').fill('zkusebni');
  await page.getByRole('button', { name: 'Save and test' }).click();
  await expect(page.locator('#s-state')).toHaveText('Works. Link reading on, sending on.');
  expect(new Set(dosly)).toEqual(new Set(['https://sender.example.ts.net:10007']));

  const zkus = (url) => page.evaluate(async (u) => {
    const blokovano = [];
    const zapis = (e) => blokovano.push(e.effectiveDirective);
    document.addEventListener('securitypolicyviolation', zapis);
    const ok = await fetch(u).then(() => true, () => false);
    await new Promise((r) => { setTimeout(r, 50); });
    document.removeEventListener('securitypolicyviolation', zapis);
    return { ok, blokovano };
  }, url);
  for (const url of ['https://sender.example.ts.net/', 'https://sender.example.ts.net:10007/']) expect(await zkus(url), url).toEqual({ ok: true, blokovano: [] });
  dosly.length = 0;
  for (const url of ['https://cizi.example/', 'https://cizi.example:10007/', 'https://cizi.ts.net.example:10007/', 'http://sender.example.ts.net:10007/']) {
    expect(await zkus(url), url).toEqual({ ok: false, blokovano: ['connect-src'] });
  }
  expect(dosly).toEqual([]);
  page.chyby = page.chyby.filter((x) => !/Content Security Policy|connect-src/.test(x)); // čekané odmítnutí cizích adres
});
