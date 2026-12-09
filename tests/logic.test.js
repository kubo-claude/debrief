import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseLapTime, formatLapTime, newDebrief, duplicateForNextRun, filterDebriefs, sortDebriefs,
  debriefToText, buildExport, validateImport, planMerge, unsavedCount, parseCornerList, cornersToText, slugify,
  exportFileName, cornerEntries,
} from '../js/logic.js';
import { BUILTIN_TRACKS } from '../js/tracks.js';

test('parseLapTime accepts usual formats', () => {
  assert.equal(parseLapTime('1:42.345'), 102345);
  assert.equal(parseLapTime('1:42.3'), 102300);
  assert.equal(parseLapTime('1:42'), 102000);
  assert.equal(parseLapTime('1.42.345'), 102345);
  assert.equal(parseLapTime('1:42,345'), 102345);
  assert.equal(parseLapTime('102.345'), 102345);
  assert.equal(parseLapTime('42.5'), 42500);
  assert.equal(parseLapTime(' 2:05.007 '), 125007);
  assert.equal(parseLapTime(''), null);
  assert.equal(parseLapTime(null), null);
  assert.ok(Number.isNaN(parseLapTime('1:75.000')));
  assert.ok(Number.isNaN(parseLapTime('abc')));
});

test('formatLapTime round-trips', () => {
  assert.equal(formatLapTime(102345), '1:42.345');
  assert.equal(formatLapTime(65007), '1:05.007');
  assert.equal(formatLapTime(null), '');
  for (const s of ['1:42.345', '2:00.000', '0:59.999']) assert.equal(formatLapTime(parseLapTime(s)), s);
});

test('newDebrief has defaults and unique ids', () => {
  const a = newDebrief({}, new Date(2026, 11, 9, 10, 5));
  const b = newDebrief();
  assert.notEqual(a.id, b.id);
  assert.equal(a.date, '2026-12-09');
  assert.equal(a.time, '10:05');
  assert.equal(a.session, 'Test');
  assert.equal(a.trackCondition, 'Dry');
  assert.deepEqual(a.balance, { entry: '', mid: '', exit: '' });
});

test('duplicateForNextRun copies context, bumps run, clears feelings', () => {
  const prev = newDebrief({ event: 'Rookie Test', trackId: 'portimao', trackName: 'Portimão', car: 'GT4', session: 'Test', run: 2,
    overall: 8, wentWell: 'x', corners: { 1: { balance: 'Understeer' } }, bestLap: 100000 });
  const next = duplicateForNextRun(prev);
  assert.notEqual(next.id, prev.id);
  assert.equal(next.run, 3);
  assert.equal(next.event, 'Rookie Test');
  assert.equal(next.trackId, 'portimao');
  assert.equal(next.car, 'GT4');
  assert.equal(next.overall, null);
  assert.equal(next.wentWell, '');
  assert.equal(next.bestLap, null);
  assert.deepEqual(next.corners, {});
});

test('filter and sort', () => {
  const list = [
    newDebrief({ date: '2026-12-09', time: '09:00', trackId: 'portimao', event: 'A', car: 'LMP3' }),
    newDebrief({ date: '2026-12-10', time: '11:00', trackId: 'portimao', event: 'A', car: 'GT4' }),
    newDebrief({ date: '2026-12-09', time: '14:00', trackId: 'most', event: 'B', car: 'LMP3' }),
  ];
  const s = sortDebriefs(list);
  assert.deepEqual(s.map((d) => d.time), ['11:00', '14:00', '09:00']);
  assert.equal(filterDebriefs(list, { track: 'portimao' }).length, 2);
  assert.equal(filterDebriefs(list, { track: 'portimao', car: 'LMP3' }).length, 1);
  assert.equal(filterDebriefs(list, { event: 'B' }).length, 1);
  assert.equal(filterDebriefs(list, {}).length, 3);
});

test('debriefToText contains the important parts and skips empty ones', () => {
  const track = BUILTIN_TRACKS.find((t) => t.id === 'spa');
  const d = newDebrief({ trackId: 'spa', trackName: 'Spa', session: 'Practice', run: 2, car: 'GT4', bestLap: 138456, bestLapNo: 5,
    overall: 7, balance: { entry: 'Understeer', mid: '', exit: 'Oversteer' }, improve: 'Later braking T1',
    corners: { 1: { balance: 'Understeer', phase: 'Entry', lostTime: true, note: 'locked FR' }, 2: {} } });
  const t = debriefToText(d, track);
  assert.match(t, /Spa – Practice Run 2/);
  assert.match(t, /Best lap: 2:18\.456 \(lap 5\)/);
  assert.match(t, /Overall 7\/10/);
  assert.match(t, /Balance: Entry Understeer · Exit Oversteer/);
  assert.match(t, /What to improve:\nLater braking T1/);
  assert.match(t, /- T1 La Source: Understeer \(entry\) – LOST TIME – locked FR/);
  assert.doesNotMatch(t, /T2/);
  assert.doesNotMatch(t, /Position/);
  assert.doesNotMatch(t, /What went well/);
});

test('cornerEntries keeps track order and unknown corners', () => {
  const track = { corners: [{ n: 1, name: '' }, { n: 2, name: 'Hairpin' }] };
  const d = newDebrief({ corners: { 2: { note: 'a' }, 1: { lostTime: true }, 9: { balance: 'Neutral' } } });
  assert.deepEqual(cornerEntries(d, track).map((e) => e.label), ['T1', 'T2 Hairpin', 'T9']);
});

test('export / validate / merge round trip', () => {
  const a = newDebrief({ updatedAt: '2026-12-09T10:00:00.000Z' });
  const b = newDebrief({ updatedAt: '2026-12-09T10:00:00.000Z' });
  const data = JSON.parse(JSON.stringify(buildExport([a, b], [{ id: 'x', name: 'X', corners: [{ n: 1, name: '' }] }])));
  const parsed = validateImport(data);
  assert.equal(parsed.debriefs.length, 2);
  assert.equal(parsed.tracks.length, 1);

  const newerB = { ...b, overall: 9, updatedAt: '2026-12-09T12:00:00.000Z' };
  const olderA = { ...a, overall: 1, updatedAt: '2026-12-09T09:00:00.000Z' };
  const c = newDebrief();
  const plan = planMerge([a, b], [olderA, newerB, c]);
  assert.equal(plan.added, 1);
  assert.equal(plan.updated, 1);
  assert.equal(plan.unchanged, 1);
  assert.deepEqual(plan.toPut.map((d) => d.id).sort(), [b.id, c.id].sort());
});

test('validateImport rejects foreign or future files, fills missing fields', () => {
  assert.throws(() => validateImport({ foo: 1 }), /not a Debrief backup/);
  assert.throws(() => validateImport([]), /not a Debrief backup/);
  assert.throws(() => validateImport({ app: 'debrief', schemaVersion: 99, debriefs: [] }), /newer version/);
  const r = validateImport({ app: 'debrief', schemaVersion: 1, debriefs: [{ id: 'a1', trackName: 'Most' }, { nope: 1 }] });
  assert.equal(r.debriefs.length, 1);
  assert.equal(r.skipped, 1);
  assert.equal(r.debriefs[0].id, 'a1');
  assert.equal(r.debriefs[0].session, 'Test');
  assert.deepEqual(r.debriefs[0].corners, {});
});

test('unsavedCount', () => {
  const list = [newDebrief({ updatedAt: '2026-12-09T10:00:00.000Z' }), newDebrief({ updatedAt: '2026-12-09T12:00:00.000Z' })];
  assert.equal(unsavedCount(list, null), 2);
  assert.equal(unsavedCount(list, '2026-12-09T11:00:00.000Z'), 1);
  assert.equal(unsavedCount(list, '2026-12-09T13:00:00.000Z'), 0);
});

test('corner list parsing', () => {
  assert.equal(parseCornerList('15').length, 15);
  assert.deepEqual(parseCornerList('1 La Source\nT2 Eau Rouge\n3.\nBus Stop'), [
    { n: 1, name: 'La Source' }, { n: 2, name: 'Eau Rouge' }, { n: 3, name: '' }, { n: 4, name: 'Bus Stop' },
  ]);
  const spa = BUILTIN_TRACKS.find((t) => t.id === 'spa');
  assert.deepEqual(parseCornerList(cornersToText(spa.corners)), spa.corners);
});

test('built-in tracks are sane', () => {
  const ids = new Set();
  for (const t of BUILTIN_TRACKS) {
    assert.ok(!ids.has(t.id), `duplicate ${t.id}`);
    ids.add(t.id);
    assert.ok(t.corners.length >= 5);
    t.corners.forEach((c, i) => assert.equal(c.n, i + 1));
  }
  assert.equal(BUILTIN_TRACKS.find((t) => t.id === 'portimao').corners.length, 15);
  assert.equal(BUILTIN_TRACKS.length, 11);
});

test('misc helpers', () => {
  assert.equal(slugify('Nürburgring Nordschleife!'), 'nurburgring-nordschleife');
  assert.match(exportFileName(new Date(2026, 11, 9, 8, 7)), /^debrief-backup-2026-12-09-0807\.json$/);
});
