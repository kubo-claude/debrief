import * as db from './db.js';
import { BUILTIN_TRACKS } from './tracks.js';
import { BALANCE, MAX_FILE_BYTES, missingFields, PHASES, PHASE_MAX } from './format.js';
import { MAX_SOURCE_CHARS, readTrackdef } from './trackdef.js';
import { cornerAt, mapHtml } from './map.js';
import { cleanTrack, convertAll } from './old.js';
import { backupName, buildBackup, notBackedUp, planMerge, readBackup, recheckDef } from './backup.js';
import { call, createSender, isActive, serviceUrl } from './send.js';
import {
  dayText, fileOf, filledCorners, findDriver, isFilled, localTime, newEvent, newRun, pickDriver, ratingOf, relatedRuns,
  runTitle, sameEvent, sameNameRun, sendPill, shortSession, suggestNext,
} from './model.js';

export const APP_VERSION = '2.0.2';
// The one-tap sender is not part of the published app: no settings for it, no request leaves the device.
const SENDER = false;

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const signed = (v) => (v > 0 ? `+${v}` : v < 0 ? `−${-v}` : '0');
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const phone = matchMedia('(max-width: 599px)');

const state = {
  events: [], runs: [], old: [], oldSkipped: 0, tracks: [],
  eventId: null, profile: {}, service: {}, lastBackupAt: null,
  persisted: null, offline: false, saveError: false,
  draft: null, // the event being added
};

// ---------- data ----------

async function loadAll() {
  const [events, runs, debriefs, tracks, eventId, profile, service, lastBackupAt] = await Promise.all([
    db.getAll('events'), db.getAll('runs'), db.getAll('debriefs'), db.getAll('tracks'),
    db.getMeta('eventId'), db.getMeta('profile'), db.getMeta('service'), db.getMeta('lastBackupAt'),
  ]);
  state.events = events.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  // keep the objects that are being edited or sent right now
  const live = new Map(state.runs.map((r) => [r.id, r]));
  state.runs = runs.map((r) => (live.get(r.id)?.updatedAt >= r.updatedAt ? live.get(r.id) : r));
  sortRuns();
  const saved = tracks.map(cleanTrack).filter(Boolean);
  state.tracks = [...BUILTIN_TRACKS.map((b) => saved.find((t) => t.id === b.id) || b), ...saved.filter((t) => !BUILTIN_TRACKS.some((b) => b.id === t.id))];
  ({ notes: state.old, skipped: state.oldSkipped } = convertAll(debriefs, state.tracks));
  state.eventId = eventId || null;
  state.profile = profile || {};
  state.service = service || {};
  state.lastBackupAt = lastBackupAt || null;
}

const sortRuns = () => state.runs.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
const eventById = (id) => state.events.find((e) => e.id === id);
const currentEvent = () => eventById(state.eventId) || state.events[0] || null;
const engineer = () => (state.profile.engineer || '').trim();
const toEngineer = () => engineer() || 'engineer';
const theirLink = () => (engineer() ? `${engineer()}'s link` : 'your engineer\'s link');
const service = () => {
  if (!SENDER) return null;
  const url = serviceUrl(state.service.url);
  return url && state.service.key ? { url, key: state.service.key } : null;
};

const timers = new Map();
/** Saves a run; typing waits a moment, everything else is written at once. */
function saveRun(run, delay = 0) {
  run.updatedAt = new Date().toISOString();
  clearTimeout(timers.get(run.id));
  if (delay) { timers.set(run.id, setTimeout(() => writeRun(run), delay)); return Promise.resolve(); }
  return writeRun(run);
}
async function writeRun(run) {
  clearTimeout(timers.get(run.id));
  timers.delete(run.id);
  if (!state.runs.includes(run)) return;
  try {
    await db.put('runs', structuredClone(run));
    showSaved(true);
  } catch (err) {
    showSaved(false);
    toast(`Could not save: ${err.message}`);
  }
}
const flush = () => Promise.all(state.runs.filter((r) => timers.has(r.id)).map(writeRun));
function showSaved(ok) {
  state.saveError = !ok;
  const el = $('#saved');
  if (el) { el.textContent = ok ? 'saved automatically' : 'NOT SAVED'; el.classList.toggle('bad-text', !ok); }
}

const sender = createSender({
  getService: service,
  change(run, send) {
    run.send = send;
    const saved = saveRun(run);
    redrawSend(run);
    return saved;
  },
});

// ---------- routing ----------

const go = (hash) => { if (location.hash !== hash) location.hash = hash; else route(); };

async function route() {
  await flush();
  if ($('#sheet').open) $('#sheet').close();
  const [, view, id] = location.hash.replace(/^#\/?/, '#/').split('/');
  const run = ['run', 'review'].includes(view) ? state.runs.find((r) => r.id === id) : null;
  document.body.dataset.view = view || 'home';
  if (view === 'run' && run) showRun(run);
  else if (view === 'review' && run) showReview(run);
  else if (view === 'new') showNew();
  else if (view === 'settings') showSettings();
  else if (view === 'old') showOld(id && decodeURIComponent(id));
  else { document.body.dataset.view = 'home'; showHome(); }
  window.scrollTo(0, 0);
}

const setTop = (html) => { $('#top').innerHTML = html; };
const setMain = (html) => { $('#main').innerHTML = html; };
const back = (href, label) => `<a class="btn back" href="${href}">‹ ${label}</a>`;
const pill = ({ text, kind }) => `<span class="pill ${kind}">${esc(text)}</span>`;

// ---------- home ----------

function trackLine(def) {
  return [def.track_name, def.variant, plural(def.corners.length, 'corner')].filter(Boolean).join(' · ');
}

const skippedNote = () => (state.oldSkipped ? `<p class="warn-text sm gap-top" data-testid="old-skipped">${plural(state.oldSkipped, 'older note')} could not be read, so ${state.oldSkipped === 1 ? 'it is' : 'they are'} not shown. Nothing was deleted from this device.</p>` : '');

function showHome() {
  const event = currentEvent();
  setTop(`<b class="brand">Debrief</b><span class="sp"></span><span id="offline">${offlinePill()}</span><a class="btn" href="#/settings">Settings</a>`);
  const oldLink = state.old.length ? `<a class="card link row" href="#/old"><span class="grow"><b>Older notes</b><span class="mu sm block">${plural(state.old.length, 'run')} from the first version of the app</span></span><span class="mu">›</span></a>` : '';
  const before = oldLink || state.oldSkipped ? `<h2 class="cap">Before</h2>${oldLink}${skippedNote()}` : '';
  if (!event) {
    setMain(`<div class="page narrow"><section class="card">
        <h1>No event yet</h1>
        <p class="mu">${SENDER ? 'Add the event from the link your engineer sent you.' : 'Save the page your engineer sent you to Files and open it here.'} The track, corners and sessions are filled in for you.</p>
        <a class="btn pri big wide" href="#/new">New event</a>
      </section>${before}</div>`);
    return;
  }
  const runs = state.runs.filter((r) => r.eventId === event.id);
  const others = state.events.filter((e) => e !== event);
  const left = notBackedUp(state.runs, state.lastBackupAt);
  const from = { link: `Loaded from ${theirLink()}`, file: 'Loaded from a file', paste: `Loaded from ${theirLink()}`, manual: 'Set up by hand, track id not verified' }[event.source];
  setMain(`<div class="page home">
    <div>
      <section class="card">
        <div class="mu sm">CURRENT EVENT</div>
        <h1 class="event-name">${esc(event.event || 'No event prefix')}</h1>
        <div class="mu">${esc(trackLine(event.def))}${event.car ? ` · Car ${esc(event.car)}` : ''}</div>
        <div class="row actions"><button class="btn pri big grow" data-do="next">+ Next run</button><a class="btn big" href="#/new">New event</a></div>
      </section>
      <h2 class="cap">Runs</h2>
      <div class="list" data-testid="runs">${runs.map((r) => {
    const n = filledCorners(r, event.def).length;
    const s = sendPill(r, event.def);
    const time = `${dayText(r.head.date)}${r.head.date === r.createdAt.slice(0, 10) || dayText(r.head.date) === 'Today' ? ` ${localTime(new Date(r.createdAt))}` : ''}`;
    return `<a class="card link row" href="#/${s.kind === 'ok' ? 'review' : 'run'}/${esc(r.id)}"><span class="grow"><b class="lg">${esc(runTitle(r.head))}</b>
          <span class="mu sm block">${esc(time)} · ${s.text === 'Draft' ? `${n} of ${plural(event.def.corners.length, 'corner')} filled` : `${plural(n, 'corner')} filled`}</span></span>${pill(s)}</a>`;
  }).join('') || '<p class="card mu">No runs yet. Tap <b>Next run</b> when you get out of the car.</p>'}</div>
      ${others.length ? `<h2 class="cap">Other events</h2><div class="list" data-testid="events">${others.map((e) => {
    const count = state.runs.filter((r) => r.eventId === e.id).length;
    return `<button class="card link row" data-do="event" data-id="${esc(e.id)}"><span class="grow"><b>${esc(e.event || 'No event prefix')}</b><span class="mu sm block">${esc(e.def.track_name)} · ${plural(count, 'run')}</span></span><span class="mu">›</span></button>`;
  }).join('')}</div>` : ''}
      ${before}
      ${left ? `<p class="mu sm center gap-top"><a href="#/settings">${plural(left, 'run')} not backed up</a></p>` : ''}
    </div>
    <section class="card map-card">${mapHtml(event.def, { w: 398, h: 500, r: 13 })}<div class="mu sm center">${esc(from)}</div></section>
  </div>`);
}

// ---------- sheet: session, run number, date ----------

function sheetHtml(head, def, isNew) {
  const i = def.sessions.findIndex((s) => s.label === head.session?.label && s.file === head.session?.file);
  return `<form method="dialog" class="sheet-form" novalidate>
    <h1>${isNew ? 'Next run' : 'Run details'}</h1>
    <div class="chips" role="radiogroup" aria-label="Session">${def.sessions.map((s, k) =>
    `<button type="button" class="btn chip" role="radio" aria-checked="${k === i}" data-session="${k}">${esc(shortSession(s.label))}</button>`).join('')}</div>
    <div class="row gap" id="run-row" ${def.sessions[i]?.run ? '' : 'hidden'}>
      <span class="grow">Run number</span>
      <button type="button" class="btn step" data-step="-1" aria-label="Run minus">−</button>
      <input class="inp num" id="f-run" inputmode="numeric" pattern="[0-9]*" maxlength="3" value="${esc(head.run)}" aria-label="Run number">
      <button type="button" class="btn step" data-step="1" aria-label="Run plus">+</button>
    </div>
    <label class="row gap"><span class="grow">Date</span><input class="inp" id="f-date" type="date" value="${esc(head.date)}"></label>
    <details><summary class="mu">Event prefix, driver, car</summary>
      <label>Event prefix<input class="inp" id="f-event" maxlength="200" value="${esc(head.event)}" autocapitalize="off" autocorrect="off" spellcheck="false"></label>
      <label>Driver<input class="inp" id="f-name" maxlength="100" value="${esc(head.driver.name)}" autocorrect="off" spellcheck="false"></label>
      <div class="two"><label>Code<input class="inp" id="f-code" maxlength="${head.driver.listed ? 20 : 4}" value="${esc(head.driver.code)}" autocapitalize="characters" autocorrect="off" spellcheck="false"></label>
      <label>Car<input class="inp" id="f-car" maxlength="20" value="${esc(head.car)}"></label></div>
    </details>
    <p class="warn-text sm" id="sheet-note" hidden></p>
    <div class="row actions"><button class="btn" value="cancel" type="submit">Cancel</button><button class="btn pri grow" type="button" data-sheet="ok">${isNew ? 'Start' : 'Save'}</button></div>
    ${isNew ? '' : '<button type="button" class="btn danger wide" data-sheet="delete">Delete run</button>'}
  </form>`;
}

/** Opens the sheet; resolves with the new head, 'delete' or null. */
function editHead(head, event, runs, isNew) {
  const dlg = $('#sheet');
  const { def } = event;
  dlg.innerHTML = sheetHtml(head, def, isNew);
  const read = () => {
    const picked = def.sessions[Number($('[data-session][aria-checked="true"]', dlg)?.dataset.session)] || head.session;
    const name = $('#f-name', dlg).value;
    const code = $('#f-code', dlg).value;
    const same = name === head.driver.name && code === head.driver.code;
    return {
      event: $('#f-event', dlg).value, session: { ...picked }, run: picked.run ? $('#f-run', dlg).value.replace(/\D/g, '') : '',
      date: $('#f-date', dlg).value, car: $('#f-car', dlg).value, driver: same ? { ...head.driver } : { listed: false, name, code },
    };
  };
  const check = () => {
    const h = read();
    const twin = runs.find((r) => r.head !== head && r.head.session?.label === h.session.label && r.head.run === h.run && r.head.date === h.date);
    const note = $('#sheet-note', dlg);
    note.hidden = !twin;
    note.textContent = twin ? `You already have ${runTitle(twin.head)} on this day.` : '';
  };
  return new Promise((resolve) => {
    let result = null;
    dlg.onclick = async (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.session) {
        $$('[data-session]', dlg).forEach((x) => x.setAttribute('aria-checked', String(x === b)));
        const s = def.sessions[Number(b.dataset.session)];
        $('#run-row', dlg).hidden = !s.run;
        if (s.run) {
          const used = runs.filter((r) => r.head !== head && r.head.session?.label === s.label && r.head.date === $('#f-date', dlg).value).map((r) => parseInt(r.head.run, 10) || 0);
          $('#f-run', dlg).value = Math.max(0, ...used) + 1;
        }
      } else if (b.dataset.step) {
        const el = $('#f-run', dlg);
        el.value = Math.max(1, (parseInt(el.value, 10) || 0) + Number(b.dataset.step));
      } else if (b.dataset.sheet === 'ok') { result = read(); dlg.close(); return; }
      else if (b.dataset.sheet === 'delete') { result = 'delete'; dlg.close(); return; }
      check();
    };
    dlg.oninput = check;
    dlg.onclose = () => { dlg.onclick = dlg.oninput = dlg.onclose = null; resolve(result); };
    check();
    dlg.showModal();
  });
}

function confirmSheet(text, okLabel, kind = 'pri') {
  const dlg = $('#sheet');
  dlg.innerHTML = `<form method="dialog" class="sheet-form"><p>${esc(text)}</p>
    <div class="row actions"><button class="btn grow" value="no">Cancel</button><button class="btn ${kind} grow" value="yes" id="confirm-ok">${esc(okLabel)}</button></div></form>`;
  return new Promise((resolve) => {
    dlg.returnValue = '';
    dlg.onclose = () => { dlg.onclose = null; resolve(dlg.returnValue === 'yes'); };
    dlg.showModal();
  });
}

async function nextRun() {
  const event = currentEvent();
  const runs = relatedRuns(event, state.events, state.runs);
  const s = suggestNext(event.def, runs);
  const draft = newRun(event, { session: event.def.sessions[s.sessionIndex], run: s.run, date: s.date });
  const head = await editHead(draft.head, event, runs, true);
  if (!head) return;
  draft.head = head;
  state.runs.unshift(draft);
  await saveRun(draft);
  go(`#/run/${draft.id}`);
}

async function editRun(run) {
  const event = eventById(run.eventId);
  const head = await editHead(run.head, event, relatedRuns(event, state.events, state.runs), false);
  if (!head) return;
  if (head === 'delete') {
    if (isActive(run.send)) { toast('It is being sent right now.'); return; }
    if (!(await confirmSheet(`Delete ${runTitle(run.head)} from this device? This cannot be undone.`, 'Delete', 'danger'))) return;
    clearTimeout(timers.get(run.id)); timers.delete(run.id);
    await db.del('runs', run.id);
    state.runs = state.runs.filter((r) => r !== run);
    go('#/');
    return;
  }
  run.head = head;
  await saveRun(run);
  route();
}

// ---------- run: one corner ----------

function ratingRow(p, v) {
  const ends = `<div class="ends"><span>− ${p.minus}</span><b>${p.label}</b><span>${p.plus} +</span></div>`;
  if (phone.matches) {
    return `<div class="phase">${ends}<div class="stepper" role="group" aria-label="${p.label}">
      <button type="button" class="btn" data-phase="${p.key}" data-add="-1" aria-label="${p.label} minus" ${v <= -PHASE_MAX ? 'disabled' : ''}>−</button>
      <div class="bar"><i class="fill ${v < 0 ? 'neg' : 'pos'} w${Math.abs(v)}"></i><i class="zero"></i><output>${signed(v)}</output></div>
      <button type="button" class="btn" data-phase="${p.key}" data-add="1" aria-label="${p.label} plus" ${v >= PHASE_MAX ? 'disabled' : ''}>+</button></div></div>`;
  }
  const cells = Array.from({ length: 2 * PHASE_MAX + 1 }, (_, i) => i - PHASE_MAX).map((n) => {
    const cls = [n === 0 ? 'z' : '', n === v ? 's' : '', v < 0 && n >= v && n < 0 ? 'u' : '', v > 0 && n <= v && n > 0 ? 'v' : ''].filter(Boolean).join(' ');
    return `<button type="button" role="radio" aria-checked="${n === v}" class="c ${cls}" data-phase="${p.key}" data-value="${n}">${signed(n)}</button>`;
  }).join('');
  return `<div class="phase">${ends}<div class="cells" role="radiogroup" aria-label="${p.label}">${cells}</div></div>`;
}

const balanceRow = (v) => `<div class="help-q mu sm">Does this balance help or bother you?</div>
  <div class="seg" role="radiogroup" aria-label="Balance">${BALANCE.map(([n, t]) =>
    `<button type="button" role="radio" class="btn" aria-checked="${n === v}" data-balance="${n}">${t}</button>`).join('')}</div>`;

const cornerTitle = (c) => `Corner ${c.number}${c.name ? ` – ${c.name}` : ''}`;

let open = null; // { run, event }

function showRun(run) {
  const event = eventById(run.eventId);
  open = { run, event };
  setTop(`${back('#/', 'Runs')}<button class="title" data-do="head" aria-label="Run details"><b>${esc(runTitle(run.head, phone.matches))}</b>
      <span class="mu sm">${esc(run.head.event)} · <span id="saved">saved automatically</span></span></button><span class="sp"></span>
      <a class="btn pri" href="#/review/${esc(run.id)}">${phone.matches ? 'Send' : 'Review &amp; send'}</a>`);
  setMain(`<div class="run">
    <aside><div id="map"></div>
      <div class="legend sm"><span class="t-cur">● Current</span><span class="t-done">● Filled</span><span class="mu">● Empty</span></div>
      <p class="mu sm center hint">Tap any corner. Empty ones can stay empty.</p></aside>
    <section id="corner" aria-live="off"></section></div>`);
  drawMap();
  drawCorner();
  if (state.saveError) showSaved(false);
}

function drawMap() {
  const { run, event } = open;
  const size = phone.matches ? { w: 360, h: 222, r: 11, pad: 18 } : innerWidth >= 1000 ? { w: 412, h: 560, r: 15 } : { w: 720, h: 380, r: 16, pad: 28 };
  $('#map').innerHTML = mapHtml(event.def, { ...size, current: run.current, filled: filledCorners(run, event.def), tap: true });
}

function drawCorner() {
  const { run, event } = open;
  const list = event.def.corners;
  const i = Math.max(0, list.findIndex((c) => c.number === run.current));
  const c = list[i];
  const r = ratingOf(run, c.number);
  const [prev, next] = [list[i - 1], list[i + 1]];
  const name = (x) => (phone.matches ? x.number : `Corner ${x.number}`);
  $('#corner').innerHTML = `<div class="row"><h1>${esc(cornerTitle(c))}</h1><span class="sp"></span><button type="button" class="btn clear sm" data-do="clear">Clear</button></div>
    <textarea id="comment" class="inp" maxlength="5000" aria-label="Comment" placeholder="What happens here? Type or dictate.">${esc(r.comment)}</textarea>
    <div id="phases">${PHASES.map((p) => ratingRow(p, r[p.key])).join('')}</div>
    <div id="balance">${balanceRow(r.balance)}</div>
    <nav class="row corner-nav">
      ${prev ? `<button type="button" class="btn prev" data-corner="${prev.number}" aria-label="Corner ${prev.number}, previous">‹ ${name(prev)}</button>` : `<button type="button" class="btn prev" disabled>‹</button>`}
      ${next ? `<button type="button" class="btn pri next" data-corner="${next.number}" aria-label="Corner ${next.number}, next">Corner ${next.number} ›</button>` : `<a class="btn pri next" href="#/review/${esc(run.id)}">Review &amp; send ›</a>`}
    </nav><p class="mu below">Helps / bothers is below</p>`;
}

function change(patch, delay = 0) {
  const { run, event } = open;
  const n = run.current;
  const r = { ...ratingOf(run, n), ...patch };
  const before = isFilled(run.ratings[n]);
  if (isFilled(r) || r.comment) run.ratings[n] = r; else delete run.ratings[n];
  saveRun(run, delay);
  if (before !== isFilled(run.ratings[n])) drawMap();
  return { run, event, r };
}

function selectCorner(n) {
  const { run } = open;
  if (!open.event.def.corners.some((c) => c.number === n)) return;
  run.current = n;
  saveRun(run);
  drawMap();
  drawCorner();
  window.scrollTo(0, 0); // on the phone the buttons are far below the heading
}

function clearCorner() {
  const { run } = open;
  const n = run.current;
  const old = run.ratings[n];
  if (!old) return;
  delete run.ratings[n];
  saveRun(run);
  drawMap(); drawCorner();
  toast(`Corner ${n} cleared.`, 'Undo', () => {
    run.ratings[n] = old;
    saveRun(run);
    if (open?.run === run && document.body.dataset.view === 'run') { drawMap(); drawCorner(); }
  });
}

function onRunClick(e) {
  const svg = e.target.closest('svg[data-tap]');
  if (svg) {
    const n = cornerAt(svg, e.clientX, e.clientY);
    if (n !== null) selectCorner(n);
    return;
  }
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.corner) selectCorner(Number(b.dataset.corner));
  else if (b.dataset.phase) {
    const p = PHASES.find((x) => x.key === b.dataset.phase);
    const old = ratingOf(open.run, open.run.current)[p.key];
    const v = b.dataset.add ? Math.max(-PHASE_MAX, Math.min(PHASE_MAX, old + Number(b.dataset.add))) : Number(b.dataset.value);
    const { r } = change({ [p.key]: v });
    const focus = b.dataset.add ? `[data-phase="${p.key}"][data-add="${b.dataset.add}"]` : `[data-phase="${p.key}"][data-value="${v}"]`;
    $('#phases').innerHTML = PHASES.map((x) => ratingRow(x, r[x.key])).join('');
    $(focus)?.focus({ preventScroll: true });
  } else if (b.dataset.balance) {
    const { r } = change({ balance: Number(b.dataset.balance) });
    $('#balance').innerHTML = balanceRow(r.balance);
    $(`[data-balance="${r.balance}"]`)?.focus({ preventScroll: true });
  }
}

// ---------- review and send ----------

let review = null; // { run, event, file, shareFile }

function showReview(run) {
  const event = eventById(run.eventId);
  const { def } = event;
  const file = fileOf(run, def);
  // prepared in advance: iOS opens the share sheet only straight from a tap
  review = { run, event, file, shareFile: new File([file.text], file.name, { type: 'application/json' }) };
  const filled = def.corners.filter((c) => isFilled(run.ratings[c.number]));
  const empty = def.corners.length - filled.length;
  const num = (v) => `<span class="n ${v < 0 ? 'neg' : v > 0 ? 'pos' : 'zero'}">${signed(v)}</span>`;
  const missing = missingFields(run.head);
  const twin = sameNameRun(run, def, state.runs.filter((r) => r.eventId === run.eventId));
  const d = JSON.parse(file.text);
  setTop(`${back(`#/run/${esc(run.id)}`, 'Edit')}<b class="title">Review &amp; send</b>`);
  setMain(`<div class="page review">
    <section class="card table">
      <div class="tr head mu sm"><span></span>${PHASES.map((p) => `<span class="n">${p.short}</span>`).join('')}<span class="com">Comment</span></div>
      ${filled.map((c) => {
    const r = ratingOf(run, c.number);
    const bal = r.balance ? BALANCE.find(([n]) => n === r.balance)[1] : '';
    return `<a class="tr" href="#/run/${esc(run.id)}" data-open="${c.number}" aria-label="Edit corner ${c.number}"><b>T${c.number}</b>${PHASES.map((p) => num(r[p.key])).join('')}
        <span class="com sm">${esc(r.comment.trim())}${bal ? `<span class="mu block">${bal}</span>` : ''}</span></a>`;
  }).join('')}
      <p class="mu sm foot">${filled.length ? (empty ? `${plural(empty, 'empty corner')} ${empty === 1 ? 'is' : 'are'} sent as zeros, same as before.` : 'Every corner is filled.') : 'Nothing is filled yet. All corners would be sent as zeros.'}</p>
    </section>
    <div class="side">
      <section class="card">
        <div class="row"><span class="mu sm grow">SESSION</span><button class="link-btn sm" data-do="head">Change</button></div><b>${esc(runTitle(run.head))}</b><div class="mu sm">${esc(dayText(run.head.date))}</div>
        <div class="mu sm gap-top">DRIVER</div><b>${esc([d.driver, d.driver_code].filter(Boolean).join(' · ') || '–')}${d.car_number ? ` · Car ${esc(d.car_number)}` : ''}</b>
        <div class="mu sm gap-top">FILE</div><div class="file" data-testid="file">${missing.length ? '–' : esc(file.name)}</div>
        ${missing.length ? `<p class="bad-text sm" data-testid="missing">Missing: ${missing.join(', ')}. Tap Change.</p>` : ''}
        ${twin && !missing.length ? `<p class="warn-text sm">${esc(runTitle(twin.head))} (${esc(dayText(twin.head.date))}) has the same file name.</p>` : ''}
        ${!d.date ? '<p class="warn-text sm">The date is empty.</p>' : ''}
      </section>
      <div id="send"></div>
    </div></div>`);
  drawSend();
}

function redrawSend(run) {
  if (review?.run === run && document.body.dataset.view === 'review') drawSend();
  else if (document.body.dataset.view === 'home') showHome();
}

/** What the status box says for each state. */
function sendStatus(s, changed) {
  const at = s ? localTime(new Date(s.at)) : '';
  const who = engineer() || 'your engineer';
  if (changed) {
    const was = { sent: `sent ${at}`, shared: `shared ${at}`, uncertain: 'maybe sent' }[s.state];
    return [{ text: 'Changed', kind: 'warn' }, `An older version was ${was}. Send again to update ${who}.`];
  }
  switch (s?.state) {
    case 'waiting': return [{ text: 'Waiting', kind: 'warn' }, 'handing the file over'];
    case 'sending': return [{ text: 'Waiting', kind: 'warn' }, 'WhatsApp is taking it'];
    case 'sent': return [{ text: `Sent ${at}`, kind: 'ok' }, 'WhatsApp accepted it'];
    case 'shared': return [{ text: `Shared ${at}`, kind: 'ok' }, 'shared by hand from this device'];
    case 'noanswer': return [{ text: 'Not sent', kind: 'bad' }, 'The sender did not answer. Nothing was sent.'];
    case 'failed': return [{ text: 'Failed', kind: 'bad' }, `${s.note} Nothing was sent.`];
    case 'uncertain': return [{ text: 'Uncertain', kind: 'bad' }, `It may already have gone. Check the chat with ${who} before you send it again.`];
    default: return null;
  }
}

function drawSend() {
  const { run, file } = review;
  const s = run.send;
  const same = s?.text === file.text && s?.name === file.name;
  const changed = !!s && !same && ['sent', 'shared', 'uncertain'].includes(s.state);
  const shown = s && (same || changed || isActive(s)) ? s : null;
  const missing = missingFields(run.head).length > 0;
  const auto = !!service();
  const active = isActive(s);
  const byHand = same && ['noanswer', 'failed'].includes(s.state);
  const share = `Share with ${esc(toEngineer())}`;
  let main;
  if (active) main = '<button class="btn pri huge wide" disabled>Sending…</button>';
  else if (same && s.state === 'sent') main = '';
  else if (same && s.state === 'uncertain') main = '<button class="btn huge wide" data-do="arrived">I checked, it arrived</button>';
  else if (byHand) main = `<button class="btn pri huge wide" data-do="share" ${missing ? 'disabled' : ''}>${share}</button><p class="mu sm center">Opens the share sheet: pick WhatsApp, then the chat</p>`;
  else if (auto) main = `<button class="btn pri huge wide" data-do="send" ${missing ? 'disabled' : ''}>Send to ${esc(toEngineer())}</button><p class="mu sm center">Goes straight to WhatsApp</p>`;
  else main = `<button class="btn pri huge wide" data-do="share" ${missing ? 'disabled' : ''}>Send to ${esc(toEngineer())}</button><p class="mu sm center">Opens the share sheet: pick WhatsApp, then the chat</p>`;
  const info = sendStatus(shown, changed);
  const box = info
    ? `<section class="card" data-testid="status" role="status"><div class="row top-align">${pill(info[0])}<span class="sm">${esc(info[1])}</span></div></section>`
    : auto ? `<section class="card"><div class="mu sm">AFTER YOU TAP</div>
        <div class="row gap-top">${pill({ text: 'Waiting', kind: 'warn' })}<span class="sm">on its way to WhatsApp</span></div>
        <div class="row gap-top">${pill({ text: 'Sent', kind: 'ok' })}<span class="sm">WhatsApp accepted it</span></div></section>` : '';
  $('#send').innerHTML = `${main}${box}
    ${byHand && auto ? `<button class="btn wide" data-do="send" ${missing ? 'disabled' : ''}>Try the sender again</button>` : ''}
    ${!byHand && (auto || (same && s.state !== 'sent')) ? `<button class="btn wide" data-do="share" ${missing ? 'disabled' : ''}>Share manually</button>` : ''}
    <button class="link-btn sm center wide" data-do="download" ${missing ? 'disabled' : ''}>Download the file</button>`;
}

async function sendNow() {
  const { run, file } = review;
  if (missingFields(run.head).length || isActive(run.send)) return;
  if (new TextEncoder().encode(file.text).length > MAX_FILE_BYTES) { toast('This file is too long for the sender. Use Share manually.'); return; }
  if (run.send?.state === 'shared' && run.send.text === file.text
    && !(await confirmSheet('You already shared this file by hand. Send it again?', 'Send again'))) return;
  await sender.send(run, file);
}

/** Must reach navigator.share without waiting for anything, otherwise iOS refuses it. */
function shareNow(force = false) {
  const { run, file, shareFile } = review;
  if (missingFields(run.head).length) return;
  const same = run.send?.text === file.text;
  if (!force) {
    const risky = !sender.stop(run);
    if (risky || (same && run.send.state === 'sent')) {
      const text = risky ? 'This file may already have been sent. Share it anyway?' : 'This file was already sent. Share it once more?';
      confirmSheetTap(text, 'Share anyway', () => shareNow(true));
      return;
    }
  }
  if (!navigator.canShare?.({ files: [shareFile] })) {
    toast('Sharing files does not work here. Use Download the file.');
    return;
  }
  let shared;
  try { shared = navigator.share({ files: [shareFile] }); } catch (err) { shared = Promise.reject(err); }
  if (force) sender.giveUp(run);
  shared.then(() => {
    if (same && run.send?.state === 'sent') return;
    run.send = { ...(run.send || {}), state: 'shared', at: new Date().toISOString(), name: file.name, text: file.text, note: '', final: true };
    saveRun(run);
    redrawSend(run);
  }, (err) => {
    if (err?.name !== 'AbortError') toast('The share sheet did not open. Tap again, or use Download the file.');
  });
}

/** Like confirmSheet, but runs the action directly inside the tap. */
function confirmSheetTap(text, label, action) {
  const dlg = $('#sheet');
  dlg.innerHTML = `<div class="sheet-form"><p>${esc(text)}</p><div class="row actions"><button class="btn grow" data-x="no">Cancel</button><button class="btn pri grow" data-x="yes">${esc(label)}</button></div></div>`;
  dlg.onclick = (e) => {
    const x = e.target.closest('button')?.dataset.x;
    if (!x) return;
    dlg.onclick = null;
    if (x === 'yes') action();
    dlg.close();
  };
  dlg.onclose = () => { dlg.onclick = dlg.onclose = null; };
  dlg.showModal();
}

function saveFile(file) {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url; a.download = file.name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// ---------- new event ----------

const emptyDraft = () => ({ link: '', def: null, source: '', busy: false, error: '', event: null, car: null, driver: null });

function showNew() {
  state.draft = emptyDraft();
  setTop(`${back('#/', 'Back')}<b class="title">New event</b>`);
  setMain(`<div class="page new"><div>
      <label for="link" class="label">${SENDER ? `Paste the link from ${esc(engineer() || 'your engineer')}` : 'Paste from the Debrief shortcut'}</label>
      <div class="row"><input id="link" class="inp grow" type="text" inputmode="url" autocapitalize="off" autocorrect="off" spellcheck="false" autocomplete="off" placeholder="${SENDER ? 'https://…' : ''}" enterkeyhint="go"><button class="btn" data-do="paste">Paste</button></div>
      <div id="found"></div>
    </div><section class="card map-card" id="new-map" hidden></section></div>`);
  drawDraft();
}

function drawDraft() {
  const d = state.draft;
  const p = state.profile;
  const needMe = d.def && (!p.name?.trim() || !p.code?.trim());
  let html = '';
  if (d.busy) html += '<section class="card gap-top2"><span class="pill warn">Loading</span></section>';
  if (d.error) html += `<section class="card gap-top2" role="alert"><span class="pill bad">Not loaded</span><p class="sm">${esc(d.error)}</p></section>`;
  if (d.def) {
    const { def } = d;
    const idx = findDriver(def.drivers, p);
    const driver = d.driver ?? pickDriver(def, p, idx);
    const row = (a, b) => `<div class="kv"><span class="mu">${a}</span><b>${b}</b></div>`;
    html += `<section class="card gap-top2" data-testid="found">${d.source === 'manual' ? pill({ text: 'Not verified', kind: 'warn' }) : pill({ text: 'Loaded', kind: 'ok' })}
      ${row('Event', esc(d.event ?? def.event_prefix) || '<span class="warn-text">missing</span>')}
      ${row('Track', esc(trackLine(def)))}
      ${row('Car', esc((d.car ?? (def.car_number || p.car)) || '–'))}
      ${row('Driver', esc([driver.name, driver.code].filter(Boolean).join(' · ')) || '–')}
      ${row('Sessions', esc(def.sessions.map((s) => shortSession(s.label)).join(', ')))}
      ${d.source === 'manual' ? `<p class="warn-text sm">This track is not from the team's file. The track id “${esc(def.track_id)}” is a guess: ask your engineer before you send anything.</p>`
    : driver.listed ? `<p class="mu sm">You are in ${esc(engineer() ? `${engineer()}'s` : 'the')} driver list, name and code are used exactly like there.</p>`
      : `<p class="mu sm">You are not in ${esc(engineer() ? `${engineer()}'s` : 'the')} driver list yet, so your saved name and code are used.</p>`}
      <details ${d.editing ? 'open' : ''}><summary class="mu sm">Edit</summary>
        <label>Event prefix<input class="inp" id="n-event" maxlength="200" value="${esc(d.event ?? def.event_prefix)}" autocapitalize="off" autocorrect="off" spellcheck="false"></label>
        <label>Car<input class="inp" id="n-car" maxlength="20" value="${esc(d.car ?? (def.car_number || p.car || ''))}"></label>
        <label>Driver<select class="inp" id="n-driver"><option value="-1">${esc([p.name, p.code].filter(Boolean).join(' · ') || 'My saved name')}</option>${def.drivers.map((x, i) =>
    `<option value="${i}" ${driver.listed && x.name === driver.name && x.code === driver.code ? 'selected' : ''}>${esc(`${x.name} · ${x.code}`)}</option>`).join('')}</select></label>
      </details></section>
      ${needMe ? `<section class="card gap-top2"><b>About you</b><p class="mu sm">Once per device. Used when you are not in the driver list.</p>${profileFields()}</section>` : ''}
      <button class="btn pri big wide gap-top2" data-do="save-event" ${needMe ? 'disabled' : ''}>Save event</button>`;
  }
  html += `<div class="center gap-top2"><label class="${SENDER ? 'link-btn sm mu' : 'btn wide'}">${SENDER ? 'No link? Open a file instead' : 'Open the page saved from the link'}<input type="file" id="file" accept=".html,.htm,.json,text/html,application/json" class="vh"></label>
    ${d.def ? '' : '<br><button class="link-btn sm mu" data-do="manual">Set up a track by hand</button>'}</div>`;
  $('#found').innerHTML = html;
  const map = $('#new-map');
  map.hidden = !d.def;
  map.innerHTML = d.def ? mapHtml(d.def, { w: 418, h: 560, r: 14 }) : '';
}

const profileFields = () => {
  const p = state.profile;
  return `<div class="three"><label>Surname<input class="inp" data-profile="name" maxlength="100" value="${esc(p.name)}" autocorrect="off" spellcheck="false"></label>
    <label>Code<input class="inp" data-profile="code" maxlength="4" value="${esc(p.code)}" autocapitalize="characters" autocorrect="off" spellcheck="false" placeholder="ABC"></label>
    <label>Car<input class="inp" data-profile="car" maxlength="20" value="${esc(p.car)}"></label></div>`;
};

function setDraft(patch) {
  state.draft = { ...emptyDraft(), link: state.draft?.link || '', ...patch };
  if (document.body.dataset.view === 'new') drawDraft();
}

function useSource(text, source) {
  try { setDraft({ def: readTrackdef(text), source }); } catch (err) { setDraft({ error: err.message }); }
}

/** Pasted text is either a link, or the content of the page from the Apple shortcut. */
async function useText(raw) {
  const text = raw.trim();
  if (!text) return;
  const input = $('#link');
  if (text.length > 500 || text.startsWith('{') || text.startsWith('<') || text.includes('TRACKDEF')) {
    input.value = '';
    useSource(text, 'paste');
    return;
  }
  const link = /^https?:\/\//i.test(text) ? text : `https://${text}`;
  input.value = text;
  const s = service();
  if (!s) { setDraft({ error: 'The app cannot open links by itself. Use the Debrief shortcut and Paste, or save the page and open it as a file.' }); return; }
  setDraft({ busy: true, link });
  const mine = state.draft;
  try {
    const r = await call(s, 'link', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: link }), ms: 12000 });
    if (state.draft !== mine) return;
    if (!r.ok) throw Object.assign(new Error(), { told: LINK_ERRORS[r.data.error] || 'The sender refused this link.' });
    setDraft({ def: recheckDef(r.data.def), source: 'link', link });
  } catch (err) {
    if (state.draft !== mine) return;
    setDraft({ error: `${err.told || 'The sender did not answer.'} You can use the Debrief shortcut, or open the saved page as a file.` });
  }
}
const LINK_ERRORS = {
  address: 'This is not a debrief link from the team.', key: 'The sender refused the key. Check it in Settings.', account: 'The sender does not know this device account.',
  redirect: 'The link leads somewhere else.', missing: 'The page does not exist.', size: 'The page is too big.', time: 'The page did not answer in time.',
  network: 'The page cannot be reached.', content: 'There is no track data on this page.', off: 'Link reading is switched off in the sender.',
};

async function openFile(file) {
  if (file.size > MAX_SOURCE_CHARS) { setDraft({ error: 'This file is too big.' }); return; }
  useSource(await file.text(), 'file');
}

function manualTrack() {
  const dlg = $('#sheet');
  dlg.innerHTML = `<form method="dialog" class="sheet-form"><h1>Track by hand</h1><p class="warn-text sm">Only when there is no link and no file. The track id cannot be checked.</p>
    <div class="list">${state.tracks.map((t) => `<button class="btn" value="${esc(t.id)}">${esc(t.name)} · ${t.corners.length}</button>`).join('')}</div><button class="btn" value="">Cancel</button></form>`;
  dlg.returnValue = '';
  dlg.onclose = () => {
    dlg.onclose = null;
    const t = state.tracks.find((x) => x.id === dlg.returnValue);
    if (!t) return;
    const last = currentEvent()?.def.sessions;
    const file = (label, name, run) => ({ label, file: name, run });
    try {
      setDraft({
        source: 'manual', editing: true,
        def: recheckDef({
          track_id: t.id, track_name: t.name, corners: t.corners.map((c) => ({ number: c.n, name: c.name || '' })), drivers: [],
          sessions: last || [file('morning session', 'morning', true), file('afternoon session', 'afternoon', true), ...['FP1', 'FP2', 'Quali', 'Race'].map((s) => file(s, s, false))],
        }),
      });
    } catch (err) { setDraft({ error: err.message }); }
  };
  dlg.showModal();
}

async function saveEvent() {
  const d = state.draft;
  if (!(d.event ?? d.def.event_prefix).trim()) { d.editing = true; drawDraft(); $('#n-event').focus(); toast('Fill in the event prefix.'); return; }
  const event = newEvent({ def: d.def, source: d.source, profile: state.profile, event: d.event ?? undefined, car: d.car ?? undefined, driver: d.driver ?? undefined });
  const known = state.events.find((e) => sameEvent(e, event));
  try {
    if (!known) { await db.put('events', event); state.events.unshift(event); }
    state.eventId = (known || event).id;
    await db.setMeta('eventId', state.eventId);
  } catch (err) { toast(`Could not save: ${err.message}`); return; }
  if (known) toast('You already have this event.');
  go('#/');
}

// ---------- settings and backup ----------

const canShareFiles = () => !!navigator.canShare?.({ files: [new File(['{}'], 'x.json', { type: 'application/json' })] });

function showSettings() {
  const p = state.profile;
  const left = notBackedUp(state.runs, state.lastBackupAt);
  setTop(`${back('#/', 'Back')}<b class="title">Settings</b>`);
  setMain(`<div class="page settings">
    <section class="card"><h2>You</h2><p class="mu sm">Used for new events when you are not in the engineer's driver list.</p>${profileFields()}
      <label>Engineer's first name<input class="inp" data-profile="engineer" maxlength="40" value="${esc(p.engineer)}" autocorrect="off" spellcheck="false"></label></section>
    ${SENDER ? `<section class="card"><h2>Sender</h2><p class="mu sm">Your own service that reads the engineer's link and sends the file to WhatsApp with one tap. Without it everything else still works and you share the file yourself.</p>
      <label>Address<input class="inp" id="s-url" type="text" inputmode="url" autocapitalize="off" autocorrect="off" spellcheck="false" autocomplete="off" placeholder="https://…" value="${esc(state.service.url)}"></label>
      <label>Key<input class="inp" id="s-key" type="password" autocomplete="off" placeholder="${state.service.key ? 'saved' : ''}"></label>
      <div class="row"><button class="btn" data-do="save-sender">Save and test</button>${state.service.url || state.service.key ? '<button class="btn" data-do="forget-sender">Remove</button>' : ''}</div>
      <p class="sm" id="s-state" role="status"></p></section>` : ''}
    <section class="card"><h2>Backup</h2><p class="mu sm">Everything lives only on this device. Last backup: <b data-testid="last-backup">${state.lastBackupAt ? esc(`${dayText(state.lastBackupAt.slice(0, 10))} ${localTime(new Date(state.lastBackupAt))}`) : 'never'}</b>${left ? ` · ${plural(left, 'run')} not backed up` : ''}</p>
      <div class="row wrap">${canShareFiles() ? '<button class="btn" data-do="backup-share">Save backup to Files…</button>' : ''}<button class="btn" data-do="backup-download">Download backup</button>
      <label class="btn">Import backup<input type="file" id="import" accept=".json,application/json" class="vh"></label></div></section>
    <section class="card"><h2>App</h2><p class="mu sm">Version ${APP_VERSION} · <span data-offline>${offlineText()}</span> · Storage ${state.persisted ? 'protected' : 'not protected, back up often'}</p>
      ${state.old.length ? `<a class="btn" href="#/old">Older notes (${state.old.length})</a>` : ''}</section></div>`);
}

async function saveSender() {
  const out = $('#s-state');
  const url = serviceUrl($('#s-url').value);
  if (!url) { out.textContent = 'The address must start with https://'; return; }
  const field = $('#s-key');
  // the saved key belongs to the saved address and must never reach another one
  const dropped = !!state.service.key && state.service.url !== url;
  state.service = { url, key: field.value.trim() || (dropped ? '' : state.service.key || '') };
  field.value = ''; // otherwise a key typed for this address would go along with the next change
  field.placeholder = state.service.key ? 'saved' : '';
  await db.setMeta('service', state.service);
  if (!state.service.key) { out.textContent = dropped ? 'New address saved. The old key was removed, enter the key for this address.' : 'Address saved. Now add the key.'; return; }
  out.textContent = 'Testing…';
  try {
    const r = await call(service(), 'health');
    out.textContent = r.ok ? `Works. Link reading ${r.data.link ? 'on' : 'off'}, sending ${r.data.send ? 'on' : 'off'}.` : (LINK_ERRORS[r.data.error] || 'The sender refused this app.');
  } catch { out.textContent = 'Saved, but the sender does not answer.'; }
}

let backupFile = null;
/** Prepared as soon as Settings open, so that sharing starts straight from the tap. */
async function prepareBackup() {
  const now = new Date();
  const [events, runs, debriefs, tracks] = await Promise.all(['events', 'runs', 'debriefs', 'tracks'].map(db.getAll));
  backupFile = { at: now.toISOString(), file: new File([JSON.stringify(buildBackup({ events, runs, debriefs, tracks }, now), null, 1)], backupName(now), { type: 'application/json' }) };
}
async function backupDone(at) {
  state.lastBackupAt = at;
  await db.setMeta('lastBackupAt', at);
  toast('Backup saved.');
  if (document.body.dataset.view === 'settings') showSettings();
}

async function importBackup(file) {
  let data;
  try { data = readBackup(JSON.parse(await file.text()), state.events); } catch (err) { toast(err instanceof SyntaxError ? 'This file is not a Debrief backup.' : err.message); return; }
  const plans = {};
  for (const s of ['events', 'runs', 'debriefs', 'tracks']) plans[s] = planMerge(await db.getAll(s), data[s]);
  const n = (k) => plans.events[k] + plans.runs[k] + plans.debriefs[k];
  if (!(await confirmSheet(`Import ${n('added')} new and ${n('updated')} newer records? ${n('unchanged')} stay as they are${data.skipped ? `, ${data.skipped} damaged are skipped` : ''}. Nothing is deleted.`, 'Import'))) return;
  try {
    for (const s of Object.keys(plans)) await db.putMany(s, plans[s].toPut);
    await loadAll();
    toast('Imported.');
  } catch (err) { toast(`Could not import: ${err.message}`); }
  go('#/');
}

// ---------- older notes ----------

function showOld(id) {
  const note = id && state.old.find((o) => o.id === id);
  if (!note) {
    setTop(`${back('#/', 'Back')}<b class="title">Older notes</b>`);
    setMain(`<div class="page narrow"><p class="mu sm">Your own notes from the first version of the app. Read only, never sent to the engineer.</p>${skippedNote()}
      <div class="list" data-testid="old">${state.old.map((o) => `<a class="card link row" href="#/old/${encodeURIComponent(o.id)}"><span class="grow"><b>${esc(o.title)}</b><span class="mu sm block">${esc(o.sub)}</span></span><span class="mu">›</span></a>`).join('')}</div></div>`);
    return;
  }
  setTop(`${back('#/old', 'Back')}<b class="title">${esc(note.title)}</b>`);
  setMain(`<div class="page narrow"><section class="card"><pre data-testid="old-text">${esc(note.text)}</pre></section><button class="btn wide" data-do="copy-old">Copy as text</button></div>`);
}

async function copyOld() {
  try { await navigator.clipboard.writeText($('[data-testid="old-text"]').textContent); toast('Copied.'); } catch { toast('Copy did not work. Select the text by hand.'); }
}

// ---------- misc ----------

let toastTimer;
function toast(msg, action, fn) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(msg)}</span>${action ? `<button class="link-btn">${esc(action)}</button>` : ''}`;
  if (action) $('button', t).onclick = () => { t.classList.remove('show'); fn(); };
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), action ? 6000 : 4000);
}

const offlineText = () => (!('serviceWorker' in navigator) ? 'Offline not supported' : state.offline ? 'Ready offline' : 'Preparing offline');
const offlinePill = () => pill({ text: offlineText(), kind: state.offline ? 'ok' : 'warn' });

async function setupOffline() {
  if (!('serviceWorker' in navigator)) return;
  try {
    await navigator.serviceWorker.register('sw.js', { scope: './' });
    await navigator.serviceWorker.ready;
    state.offline = true;
    const el = $('#offline');
    if (el) el.innerHTML = offlinePill();
    $$('[data-offline]').forEach((x) => { x.textContent = offlineText(); });
  } catch (err) { console.warn('Offline setup failed', err); }
}

const ACTIONS = {
  next: nextRun,
  async event(b) { state.eventId = b.dataset.id; await db.setMeta('eventId', state.eventId); showHome(); window.scrollTo(0, 0); },
  head: () => editRun(document.body.dataset.view === 'review' ? review.run : open.run),
  clear: clearCorner,
  send: sendNow,
  share: () => shareNow(),
  download: () => saveFile(review.shareFile),
  arrived() { const { run } = review; run.send = { ...run.send, state: 'sent', final: true }; saveRun(run); drawSend(); },
  async paste() {
    try { await useText(await navigator.clipboard.readText()); } catch { $('#link').focus(); toast('Hold the field and choose Paste.'); }
  },
  manual: manualTrack,
  'save-event': saveEvent,
  'save-sender': saveSender,
  async 'forget-sender'() { state.service = {}; await db.setMeta('service', {}); showSettings(); },
  'backup-share'() {
    if (!backupFile) return;
    const { at, file } = backupFile;
    navigator.share({ files: [file] }).then(() => backupDone(at), (err) => { if (err?.name !== 'AbortError') toast('Sharing did not work. Use Download backup.'); });
  },
  'backup-download'() { if (backupFile) { saveFile(backupFile.file); backupDone(backupFile.at); } },
  'copy-old': copyOld,
};

function listen() {
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-do]');
    if (b) { ACTIONS[b.dataset.do]?.(b); return; }
    const row = e.target.closest('[data-open]');
    if (row) { review.run.current = Number(row.dataset.open); saveRun(review.run); return; }
    if (e.target.closest('.run')) onRunClick(e);
  });
  document.addEventListener('keydown', (e) => {
    const dot = e.target.closest?.('g[data-corner]');
    if (dot && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); selectCorner(Number(dot.dataset.corner)); }
    if (e.target.id === 'link' && e.key === 'Enter') useText(e.target.value);
  });
  document.addEventListener('paste', (e) => {
    if (e.target.id !== 'link') return;
    e.preventDefault();
    useText(e.clipboardData.getData('text/plain'));
  });
  document.addEventListener('input', (e) => {
    const el = e.target;
    if (el.id === 'comment') change({ comment: el.value }, 250);
    else if (el.dataset.profile) {
      state.profile = { ...state.profile, [el.dataset.profile]: el.value };
      db.setMeta('profile', state.profile).catch((err) => toast(`Could not save: ${err.message}`));
      if (document.body.dataset.view === 'new') $('[data-do="save-event"]').disabled = !state.profile.name?.trim() || !state.profile.code?.trim();
    } else if (el.id === 'n-event') state.draft.event = el.value;
    else if (el.id === 'n-car') state.draft.car = el.value;
  });
  document.addEventListener('change', async (e) => {
    const el = e.target;
    if (el.id === 'file' && el.files[0]) await openFile(el.files[0]);
    else if (el.id === 'import' && el.files[0]) { const f = el.files[0]; el.value = ''; await importBackup(f); }
    else if (['n-event', 'n-car', 'n-driver'].includes(el.id)) {
      if (el.id === 'n-driver') state.draft.driver = pickDriver(state.draft.def, state.profile, Number(el.value));
      state.draft.editing = true;
      drawDraft();
    }
  });
  // write everything before iOS puts the app to sleep
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush();
    else state.runs.filter((r) => r.send?.state === 'uncertain' && !r.send.final).forEach((r) => sender.resume(r));
  });
  window.addEventListener('pagehide', flush);
  window.addEventListener('hashchange', () => { route(); if (location.hash === '#/settings') prepareBackup(); });
  const redraw = () => { if (document.body.dataset.view === 'run') { flush(); showRun(open.run); } };
  phone.addEventListener('change', redraw);
  matchMedia('(min-width: 1000px)').addEventListener('change', redraw);
}

async function boot() {
  try { await loadAll(); } catch (err) {
    setMain(`<p class="card bad-text">Storage is not available (${esc(err?.message)}).</p>`);
    return;
  }
  listen();
  await route();
  if (location.hash === '#/settings') prepareBackup();
  setupOffline();
  state.runs.forEach((r) => sender.resume(r));
  state.persisted = await db.requestPersist();
}
boot();
