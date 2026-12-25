import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateTrackdef } from '../js/trackdef.js';
import { mapHtml, layout } from '../js/map.js';
import { serviceUrl } from '../js/send.js';
import {
  dayText, fileOf, filledCorners, findDriver, newEvent, newRun, pickDriver, relatedRuns, runTitle, sameEvent, sameNameRun, sendPill, suggestNext,
} from '../js/model.js';
import { trackdef } from './pomoc/data.js';

const def = validateTrackdef(trackdef());
const at = (h, m = 0) => new Date(2031, 2, 1, h, m);
const event = () => newEvent({ def, source: 'link', profile: { name: 'Testovič', code: 'TES', car: '5' } }, at(8));
const run = (e, sessionIndex, no, when) => newRun(e, { session: def.sessions[sessionIndex], run: no, date: '2031-03-01' }, when);

test('jezdec: příjmení bez diakritiky, pak kód, nejasné nevybírat', () => {
  assert.equal(findDriver(def.drivers, { name: 'kun', code: '' }), 0);
  assert.equal(findDriver(def.drivers, { name: 'Franta KŮŇ', code: 'XXX' }), 0);
  assert.equal(findDriver(def.drivers, { name: 'Jiný', code: 'kun' }), 0);
  assert.equal(findDriver(def.drivers, { name: 'Modrak', code: 'MDB' }), 2);
  assert.equal(findDriver(def.drivers, { name: 'Modrak', code: '' }), -1);
  assert.equal(findDriver(def.drivers, { name: '', code: '' }), -1);
  assert.deepEqual(pickDriver(def, { name: 'kun' }), { listed: true, name: 'Žlutý Kůň', code: 'KUN' });
  assert.deepEqual(pickDriver(def, { name: 'Testovič', code: 'TES' }), { listed: false, name: 'Testovič', code: 'TES' });
});

test('závod: auto od týmu má přednost, stejný odkaz je stejný závod', () => {
  assert.equal(event().car, '77');
  assert.ok(sameEvent(event(), event()));
  assert.ok(!sameEvent(event(), { ...event(), event: 'jiny' }));
});

test('další jízda: číslo o jedna, odpoledne druhá část dne, po kvalifikaci závod', () => {
  const e = event();
  assert.deepEqual(suggestNext(def, [], at(9)), { sessionIndex: 0, run: '1', date: '2031-03-01' });
  const r1 = run(e, 0, '1', at(9));
  assert.equal(suggestNext(def, [r1], at(10)).run, '2');
  assert.deepEqual(suggestNext(def, [r1], at(14)), { sessionIndex: 1, run: '1', date: '2031-03-01' });
  const q = run(e, 2, '', at(15));
  assert.deepEqual(suggestNext(def, [r1, q], at(16)), { sessionIndex: 3, run: '', date: '2031-03-01' });
  assert.equal(suggestNext(def, [r1], new Date(2031, 2, 2, 9)).run, '1');
});

test('nová jízda je prázdná a čísluje se i přes znovu nahraný závod', () => {
  const [e1, e2] = [event(), event()];
  const r1 = run(e1, 0, '1', at(9));
  r1.ratings[3] = { anbremsen: 2, comment: '' };
  const r2 = run(e1, 0, '2', at(10));
  assert.deepEqual(filledCorners(r1, def), [3]);
  assert.deepEqual(r2.ratings, {});
  assert.deepEqual(relatedRuns(e2, [e1, e2], [r1, r2]).length, 2);
});

test('stejný název souboru se pozná, názvy a štítky', () => {
  const e = event();
  const [a, b] = [run(e, 0, '1', at(9)), run(e, 0, '1', at(10))];
  assert.equal(sameNameRun(b, def, [a, b]), a);
  assert.equal(runTitle(a.head), 'Morning session · run 1');
  assert.equal(runTitle(a.head, true), 'Morning · run 1');
  assert.equal(dayText('2031-03-01', at(12)), 'Today');
  assert.equal(sendPill(a, def).text, 'Draft');
  a.send = { state: 'sent', at: at(9, 30).toISOString(), text: fileOf(a, def).text };
  assert.equal(sendPill(a, def).text, 'Sent 09:30');
  a.ratings[1] = { mitte: 1 };
  assert.equal(sendPill(a, def).text, 'Changed after sending');
});

test('mapa: všechny zatáčky v obrázku a bez překryvu, bez obrysu mřížka', () => {
  for (const [w, h, r] of [[412, 560, 15], [360, 222, 11]]) {
    const { corners } = layout(def, w, h, 30, r);
    assert.equal(corners.length, 15);
    for (const c of corners) assert.ok(c.x > r && c.x < w - r && c.y > r && c.y < h - r);
    for (const a of corners) for (const b of corners) if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > 2 * r - 1);
  }
  assert.match(mapHtml({ ...def, centerline: null }, { w: 1, h: 1, tap: true }), /grid-map/);
});

test('adresa služby jen https, http jen při vývoji na localhost', () => {
  assert.equal(serviceUrl('https://sender.example.ts.net/', 'app.example'), 'https://sender.example.ts.net');
  assert.equal(serviceUrl('http://127.0.0.1:9', 'localhost'), 'http://127.0.0.1:9');
  assert.equal(serviceUrl('http://127.0.0.1:9', 'app.example'), '');
  assert.equal(serviceUrl('javascript:alert(1)', 'localhost'), '');
  assert.equal(serviceUrl('https://a:b@x.example', 'app.example'), '');
});
