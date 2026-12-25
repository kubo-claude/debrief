import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import * as db from '../js/db.js';
import { convertAll } from '../js/old.js';
import { buildBackup, planMerge, readBackup } from '../js/backup.js';
import { fileOf, newEvent, newRun } from '../js/model.js';
import { validateTrackdef } from '../js/trackdef.js';
import { staraTrat, staryZaznam, trackdef } from './pomoc/data.js';

/** Databáze přesně tak, jak ji založila verze 1.0.0. */
function staraDb(idb) {
  return new Promise((resolve, reject) => {
    const req = idb.open('debrief', 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('debriefs', { keyPath: 'id' });
      req.result.createObjectStore('tracks', { keyPath: 'id' });
      req.result.createObjectStore('meta');
    };
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const t = req.result.transaction(['debriefs', 'tracks', 'meta'], 'readwrite');
      t.objectStore('debriefs').put(staryZaznam('old-1'));
      t.objectStore('debriefs').put({ ...staryZaznam('old-2'), date: '2031-03-02', corners: null, balance: null });
      t.objectStore('tracks').put(staraTrat());
      t.objectStore('meta').put('2031-03-01T00:00:00.000Z', 'lastBackupAt');
      t.oncomplete = () => { req.result.close(); resolve(); };
    };
  });
}

const novy = () => {
  const def = validateTrackdef(trackdef());
  const event = newEvent({ def, source: 'file', profile: { name: 'Testovič', code: 'TES' } });
  const run = newRun(event, { session: def.sessions[0], run: '1', date: '2031-03-01' });
  run.ratings[2] = { anbremsen: 1, einlenken: 0, mitte: 0, ausgang: 0, traktion: 0, balance: 2, comment: 'ok' };
  return { def, event, run };
};

test('přechod ze staré databáze: nic se nezmění ani neztratí a jde to přečíst', async () => {
  globalThis.indexedDB = new IDBFactory();
  await staraDb(indexedDB);
  await db._reset();
  const stare = await db.getAll('debriefs');
  assert.deepEqual(stare.find((d) => d.id === 'old-1'), staryZaznam('old-1'));
  assert.equal(stare.length, 2);
  assert.deepEqual(await db.getAll('tracks'), [staraTrat()]);
  assert.equal(await db.getMeta('lastBackupAt'), '2031-03-01T00:00:00.000Z');
  assert.deepEqual(await db.getAll('runs'), []);
  const { notes: [druhy, prvni], skipped } = convertAll(stare, [staraTrat()]);
  assert.equal(skipped, 0);
  assert.equal(druhy.id, 'old-2');
  for (const x of ['Best lap: 1:41.234 (lap 7)', 'track 0°C', 'Overall 7/10', 'Entry Understeer', 'Exit Oversteer', 'Braking: 4/5', 'Brzdy <b>dobré</b>', 'Tlaky?', 'T3 Vlásenka: Understeer (entry) – LOST TIME – pozdě "na plyn"']) {
    assert.ok(prvni.text.includes(x), x);
  }
  const { event, run } = novy();
  await db.put('events', event); await db.put('runs', run);
  assert.deepEqual(await db.get('runs', run.id), run);
  assert.equal((await db.getAll('debriefs')).length, 2);
});

test('záloha tam a zpět dá stejné soubory, starou zálohu umí taky', () => {
  const { def, event, run } = novy();
  const z = JSON.parse(JSON.stringify(buildBackup({ events: [event], runs: [run], debriefs: [staryZaznam()], tracks: [staraTrat()] })));
  const b = readBackup(z);
  assert.equal(b.skipped, 0);
  assert.deepEqual(fileOf(b.runs[0], b.events[0].def), fileOf(run, def));
  assert.deepEqual(b.events[0].def, def);
  const v1 = readBackup({ app: 'debrief', schemaVersion: 1, exportedAt: '', debriefs: [staryZaznam()], tracks: [] });
  assert.deepEqual(v1.debriefs, [staryZaznam()]);
});

test('záloha: cizí a poškozený obsah', () => {
  const { event, run } = novy();
  assert.throws(() => readBackup({}));
  assert.throws(() => readBackup({ app: 'debrief', schemaVersion: 99, debriefs: [] }));
  const zla = { ...run, ratings: { 2: { anbremsen: 99, comment: { x: 1 } }, 777: { anbremsen: 1 } }, current: '"><img>', send: { state: 'sending', text: 'x', at: 'x' } };
  const b = readBackup({ app: 'debrief', schemaVersion: 2, debriefs: [{ id: '"><img>' }], events: [event, { id: 'x' }], runs: [zla, { ...run, id: 'b', eventId: 'neni' }] });
  assert.equal(b.skipped, 3);
  assert.equal(b.runs[0].ratings[2].anbremsen, 0);
  assert.equal(b.runs[0].ratings[2].comment, '');
  assert.equal(b.runs[0].ratings[777], undefined);
  assert.equal(b.runs[0].current, 1);
  assert.equal(b.runs[0].send.state, 'uncertain');
});

// hodnota, kterou nejde převést na text: String(NEJDE) spadne
const NEJDE = { toString: 1, valueOf: 1 };

test('záloha: poškozený starý záznam a trať se složí jen ze známých polí a jdou zobrazit', () => {
  const zly = {
    ...staryZaznam(), navic: { x: 1 }, event: NEJDE, trackName: 5, run: '2', bestLap: NEJDE, laps: [1], updatedAt: NEJDE, balance: { entry: NEJDE, mid: 'Neutral', jine: 1 },
    corners: { 3: { balance: 'Understeer', phase: NEJDE, lostTime: 'ano', note: 7, navic: 1 }, 4: null, x: { note: 'x' }, 100: { note: 'x' } },
  };
  const trate = [
    { ...staraTrat(), navic: NEJDE, corners: [null, { n: 0, name: '' }, { n: 100, name: '' }, { n: 1.5, name: '' }, { n: 2, name: NEJDE }, { n: 3, name: 'Vlásenka', navic: 1 }] },
    { id: 'prazdna', name: 'X', corners: [null, { n: '1', name: 'x' }] }, { id: 'bez-jmena', name: NEJDE, corners: [{ n: 1, name: '' }] },
  ];
  const b = readBackup(JSON.parse(JSON.stringify({ app: 'debrief', schemaVersion: 1, debriefs: [zly], tracks: trate })));
  const { notes, skipped } = convertAll(b.debriefs, b.tracks);
  assert.deepEqual([notes.length, skipped], [1, 0]);
  const d = b.debriefs[0];
  assert.deepEqual(Object.keys(d).sort(), Object.keys(staryZaznam()).sort());
  assert.deepEqual([d.event, d.trackName, d.run, d.bestLap, d.laps, d.overall, d.updatedAt], ['', '', null, null, null, 7, new Date(0).toISOString()]);
  assert.deepEqual(d.balance, { entry: '', mid: 'Neutral', exit: '' });
  assert.deepEqual(d.corners, { 3: { balance: 'Understeer', phase: '', lostTime: false, note: '' } });
  assert.deepEqual(b.tracks, [{ id: 'example', name: 'Example Ring', corners: [{ n: 3, name: 'Vlásenka' }] }]);
  const nekonecno = readBackup(JSON.parse('{"app":"debrief","schemaVersion":1,"debriefs":[{"id":"a","bestLap":1e999}]}'));
  assert.equal(nekonecno.debriefs[0].bestLap, null);
});

test('vadný uložený záznam se přeskočí, ostatní zůstanou a databáze se nezmění', async () => {
  globalThis.indexedDB = new IDBFactory();
  await db._reset();
  const vadny = { ...staryZaznam('vadny'), corners: { 1: { balance: 'Understeer', phase: NEJDE } } };
  await db.putMany('debriefs', [vadny, staryZaznam('dobry')]);
  const { notes, skipped } = convertAll(await db.getAll('debriefs'), [staraTrat()]);
  assert.deepEqual([notes.map((o) => o.id), skipped], [['dobry'], 1]);
  assert.deepEqual(await db.get('debriefs', 'vadny'), vadny);
  assert.equal(planMerge([{ id: 'a', updatedAt: NEJDE }], [{ id: 'a', updatedAt: '1' }]).updated, 1);
});

test('sloučení nikdy nemaže a starším nepřepíše', () => {
  const p = planMerge([{ id: 'a', updatedAt: '2' }, { id: 'c', updatedAt: '1' }], [{ id: 'a', updatedAt: '1' }, { id: 'b', updatedAt: '1' }, { id: 'c', updatedAt: '2' }]);
  assert.deepEqual([p.toPut.map((x) => x.id), p.added, p.updated, p.unchanged], [['b', 'c'], 1, 1, 1]);
});
