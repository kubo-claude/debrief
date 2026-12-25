import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildFile, checkFile, MAX_FILE_BYTES, missingFields } from '../js/format.js';
import { readTrackdef, validateTrackdef } from '../js/trackdef.js';
import { stranka, trackdef } from './pomoc/data.js';

const def = () => validateTrackdef(trackdef());
const head = () => ({ event: '2031_R01_Example', session: def().sessions[0], run: '2', driver: { listed: false, name: 'Testovič', code: 'tes' }, car: '77', date: '2031-03-01' });

test('soubor: název, prázdné zatáčky jako nuly, platný obsah', () => {
  const f = buildFile(def(), head(), { 5: { anbremsen: -2, comment: 'Zadek "ujíždí" 😀\nhned', balance: -1 } });
  assert.equal(f.name, '2031_R01_Example_morning-run2_TES_debrief.json');
  assert.equal(checkFile(f.name, f.text), '');
  const d = JSON.parse(f.text);
  assert.equal(d.corners.length, 15);
  assert.equal(d.corners[4].anbremsen, -2);
  assert.equal(d.corners[4].comment, 'Zadek "ujíždí" 😀\nhned');
  assert.deepEqual([d.corners[0].mitte, d.corners[0].balance, d.corners[0].comment], [0, 0, '']);
});

test('kontrola souboru odmítne cizí obsah i jiný název', () => {
  const f = buildFile(def(), head(), {});
  const zmena = (fn) => { const d = JSON.parse(f.text); fn(d); return JSON.stringify(d, null, 2); };
  assert.ok(checkFile(f.name, 'ahoj'));
  assert.ok(checkFile(f.name, zmena((d) => { d.navic = 1; })));
  assert.ok(checkFile(f.name, zmena((d) => { d.corners[0].mitte = 7; })));
  assert.ok(checkFile(f.name, zmena((d) => { d.corners[0].balance = 0.5; })));
  assert.ok(checkFile(f.name, JSON.stringify(JSON.parse(f.text))), 'jiné formátování');
  assert.ok(checkFile('../x.json', f.text));
  assert.ok(checkFile(f.name.replace('TES', 'XXX'), f.text));
  assert.ok(MAX_FILE_BYTES === 50000);
});

test('chybějící hlavička se pozná', () => {
  assert.deepEqual(missingFields(head()), []);
  assert.ok(missingFields({ ...head(), event: ' ' }).length);
  assert.ok(missingFields({ ...head(), driver: { listed: false, name: '', code: '' } }).length);
});

test('týmový soubor: stránka, .json i Base64 dají totéž a neznámé položky se zahodí', () => {
  const t = { ...trackdef(), source_kml: 'tajné', save: 'x' };
  const a = readTrackdef(stranka(t));
  assert.deepEqual(readTrackdef(JSON.stringify(t)), a);
  assert.deepEqual(readTrackdef(Buffer.from(stranka(t)).toString('base64')), a);
  assert.equal(a.event_prefix, '2031_R01_Example');
  assert.equal(a.drivers[0].name, 'Žlutý Kůň');
  assert.ok(!('source_kml' in a) && !('save' in a));
});

test('týmový soubor: špatný tvar, meze a kód místo dat se odmítnou', () => {
  const spatne = (fn) => { const t = trackdef(); fn(t); return () => validateTrackdef(t); };
  assert.throws(() => readTrackdef('<html>nic</html>'));
  assert.throws(() => readTrackdef('const TRACKDEF = {a: alert(1)};'));
  assert.throws(spatne((t) => { t.corners = []; }));
  assert.throws(spatne((t) => { t.corners[1].number = 1; }));
  assert.throws(spatne((t) => { t.corners[1].number = '<img>'; }));
  assert.throws(spatne((t) => { t.track_id = 5; }));
  assert.throws(spatne((t) => { t.app.sessions = [5]; }));
});
