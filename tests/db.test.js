import 'fake-indexeddb/auto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as db from '../js/db.js';
import { newDebrief, buildExport, validateImport, planMerge } from '../js/logic.js';

test('save, list, update, delete debriefs', async () => {
  const a = newDebrief({ trackName: 'Portimão' });
  const b = newDebrief({ trackName: 'Most' });
  await db.saveDebrief(a);
  await db.saveDebrief(b);
  assert.equal((await db.listDebriefs()).length, 2);

  await db.saveDebrief({ ...a, overall: 8 });
  assert.equal((await db.get('debriefs', a.id)).overall, 8);
  assert.equal((await db.listDebriefs()).length, 2);

  await db.deleteDebrief(b.id);
  const rest = await db.listDebriefs();
  assert.deepEqual(rest.map((d) => d.id), [a.id]);
});

test('meta and tracks', async () => {
  await db.setMeta('lastExportAt', '2026-12-09T10:00:00.000Z');
  assert.equal(await db.getMeta('lastExportAt'), '2026-12-09T10:00:00.000Z');
  assert.equal(await db.getMeta('missing'), undefined);
  await db.saveTrack({ id: 'test-track', name: 'Test track', corners: [{ n: 1, name: '' }] });
  assert.equal((await db.listCustomTracks()).length, 1);
  await db.deleteTrack('test-track');
  assert.equal((await db.listCustomTracks()).length, 0);
});

test('backup round trip through storage', async () => {
  const before = await db.listDebriefs();
  const json = JSON.stringify(buildExport(before, []));
  for (const d of before) await db.deleteDebrief(d.id);
  assert.equal((await db.listDebriefs()).length, 0);
  const { debriefs } = validateImport(JSON.parse(json));
  const plan = planMerge(await db.listDebriefs(), debriefs);
  await db.putMany('debriefs', plan.toPut);
  assert.deepEqual((await db.listDebriefs()).map((d) => d.id).sort(), before.map((d) => d.id).sort());
});

test('data survives reopening the database', async () => {
  const d = newDebrief({ trackName: 'Brno' });
  await db.saveDebrief(d);
  db._reset();
  assert.equal((await db.get('debriefs', d.id)).trackName, 'Brno');
});
