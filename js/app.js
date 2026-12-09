import * as db from './db.js';
import { BUILTIN_TRACKS } from './tracks.js';
import {
  SESSIONS, CONDITIONS, WEATHER, BALANCE, PHASES, CARS,
  newDebrief, duplicateForNextRun, sortDebriefs, filterDebriefs, distinctValues,
  parseLapTime, formatLapTime, debriefToText, cornerLabel, cornerHasData, cornerEntries,
  buildExport, exportFileName, validateImport, planMerge, unsavedCount,
  slugify, parseCornerList, cornersToText,
} from './logic.js';

export const APP_VERSION = '1.0.0';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const state = {
  debriefs: [],
  tracks: [],          // effective list (built-in + overrides + custom)
  current: null,       // debrief being edited
  filters: { track: '', event: '', car: '' },
  lastExportAt: null,
  persisted: null,
  offlineReady: false,
};

// ---------- data ----------

async function loadAll() {
  const [debriefs, stored, lastExportAt, filters] = await Promise.all([
    db.listDebriefs(), db.listCustomTracks(), db.getMeta('lastExportAt'), db.getMeta('filters'),
  ]);
  state.debriefs = sortDebriefs(debriefs);
  state.storedTracks = stored;
  state.tracks = mergeTracks(stored);
  state.lastExportAt = lastExportAt || null;
  if (filters) state.filters = { ...state.filters, ...filters };
}

function mergeTracks(stored) {
  const byId = new Map(stored.map((t) => [t.id, t]));
  const list = BUILTIN_TRACKS.map((b) => (byId.has(b.id) ? { ...b, ...byId.get(b.id), builtin: true, edited: true } : { ...b, builtin: true }));
  for (const t of stored) if (!BUILTIN_TRACKS.some((b) => b.id === t.id)) list.push({ ...t, builtin: false });
  return list;
}

const trackById = (id) => state.tracks.find((t) => t.id === id);

let saveTimer = null;
let savePending = null;
function scheduleSave() {
  setSaveStatus('Saving…');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSave, 350);
}
async function flushSave() {
  clearTimeout(saveTimer);
  saveTimer = null;
  const d = state.current;
  if (!d) return;
  d.updatedAt = new Date().toISOString();
  savePending = db.saveDebrief(structuredClone(d));
  try {
    await savePending;
    const i = state.debriefs.findIndex((x) => x.id === d.id);
    if (i >= 0) state.debriefs[i] = structuredClone(d); else state.debriefs.push(structuredClone(d));
    state.debriefs = sortDebriefs(state.debriefs);
    setSaveStatus('Saved');
  } catch (err) {
    setSaveStatus('Not saved!');
    toast(`Could not save: ${err.message}`);
  } finally {
    savePending = null;
  }
}
function setSaveStatus(text) {
  const el = $('#save-status');
  if (el) el.textContent = text;
}

// ---------- routing ----------

function go(hash) { if (location.hash !== hash) location.hash = hash; else route(); }

async function route() {
  if (saveTimer) await flushSave();
  const [, view, id] = location.hash.replace(/^#\/?/, '#/').split('/');
  if (view === 'edit' && id) return showEdit(id);
  if (view === 'backup') return showBackup();
  if (view === 'tracks') return showTracks(id);
  if (view === 'help') return showHelp();
  return showList();
}

function setTopbar(html) { $('#topbar').innerHTML = html; }
function setMain(html) {
  const main = $('#main');
  main.innerHTML = html;
  window.scrollTo(0, 0);
}

// ---------- list ----------

function backupBanner() {
  const n = unsavedCount(state.debriefs, state.lastExportAt);
  if (!n) return '';
  return `<a class="banner" href="#/backup" data-testid="backup-banner">
    <strong>${n} run${n > 1 ? 's' : ''} not backed up.</strong> Safari can delete app data – tap to back up now.</a>`;
}

function showList() {
  state.current = null;
  setTopbar(`<h1 class="brand">Debrief</h1>
    <nav class="topnav"><a href="#/tracks">Tracks</a><a href="#/backup">Backup</a><a href="#/help">Help</a></nav>`);
  const f = state.filters;
  const list = filterDebriefs(state.debriefs, f);
  const opt = (values, sel, label) =>
    `<option value="">${label}</option>` + values.map(([v, t]) => `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(t)}</option>`).join('');
  const trackOpts = [...new Map(state.debriefs.filter((d) => d.trackId || d.trackName)
    .map((d) => [d.trackId || d.trackName, d.trackName || d.trackId])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const last = state.debriefs[0];
  setMain(`
    ${backupBanner()}
    <div class="actions-row">
      <button class="btn btn-primary btn-big" data-action="new">+ New run</button>
      ${last ? `<button class="btn btn-big" data-action="next" data-testid="next-run">Next run <small>${esc(last.trackName || '')} · ${esc(last.session)} ${Number(last.run || 0) + 1}</small></button>` : ''}
    </div>
    ${state.debriefs.length ? `
    <div class="filters" role="group" aria-label="Filter">
      <select data-filter="track" aria-label="Track">${opt(trackOpts, f.track, 'All tracks')}</select>
      <select data-filter="event" aria-label="Event">${opt(distinctValues(state.debriefs, 'event').map((v) => [v, v]), f.event, 'All events')}</select>
      <select data-filter="car" aria-label="Car">${opt(distinctValues(state.debriefs, 'car').map((v) => [v, v]), f.car, 'All cars')}</select>
    </div>` : ''}
    <ul class="cards" data-testid="list">
      ${list.map(cardHtml).join('') || `<li class="empty">${state.debriefs.length ? 'No runs match the filter.' : 'No debriefs yet. Tap <b>New run</b> after your first run.'}</li>`}
    </ul>
    <p class="foot">Debrief ${APP_VERSION} · <span data-offline>${offlineText()}</span></p>`);
}

function cardHtml(d) {
  const best = d.bestLap != null ? formatLapTime(d.bestLap) : '';
  return `<li><a class="card" href="#/edit/${esc(d.id)}">
    <span class="card-main"><strong>${esc(d.trackName || 'No track')}</strong> · ${esc(d.session)} · Run ${esc(d.run ?? '-')}</span>
    <span class="card-sub">${esc(d.date)} ${esc(d.time)}${d.event ? ` · ${esc(d.event)}` : ''}${d.car ? ` · ${esc(d.car)}` : ''}</span>
    <span class="card-stats">${best ? `<span class="mono">${best}</span>` : ''}${d.overall != null ? `<span class="pill">${esc(d.overall)}/10</span>` : ''}</span>
  </a></li>`;
}

async function createRun(fromPrev) {
  const d = fromPrev ? duplicateForNextRun(fromPrev) : newDebrief();
  if (!fromPrev && state.debriefs[0]) {
    // a fresh run still remembers the car and event of the newest debrief – quicker on a test day
    const p = state.debriefs[0];
    Object.assign(d, { event: p.event, car: p.car, trackId: p.trackId, trackName: p.trackName, run: 1 });
  }
  await db.saveDebrief(d);
  state.debriefs = sortDebriefs([d, ...state.debriefs]);
  go(`#/edit/${d.id}`);
}

// ---------- edit ----------

function seg(field, options, value, { cls = '', label = '' } = {}) {
  return `<div class="seg ${cls}" role="group" ${label ? `aria-label="${esc(label)}"` : ''}>${options.map((o) => {
    const [v, t] = Array.isArray(o) ? o : [o, o];
    return `<button type="button" class="seg-btn" data-field="${esc(field)}" data-value="${esc(v)}" aria-pressed="${String(v) === String(value ?? '')}">${esc(t)}</button>`;
  }).join('')}</div>`;
}

function rating(field, value, max = 10, label = '') {
  const opts = Array.from({ length: max }, (_, i) => [i + 1, i + 1]);
  return seg(field, opts, value, { cls: `seg-rating seg-${max}`, label });
}

function stepper(field, value, label, { min = 0 } = {}) {
  return `<div class="stepper">
    <button type="button" class="btn step" data-step="-1" data-for="${field}" aria-label="${esc(label)} minus">−</button>
    <input id="f-${field}" data-field="${field}" data-type="int" inputmode="numeric" pattern="[0-9]*" value="${esc(value ?? '')}" min="${min}" aria-label="${esc(label)}">
    <button type="button" class="btn step" data-step="1" data-for="${field}" aria-label="${esc(label)} plus">+</button>
  </div>`;
}

function field(label, control, extra = '') {
  return `<div class="field ${extra}"><span class="label">${label}</span>${control}</div>`;
}

function textarea(fieldName, label, value, placeholder = '') {
  return `<label class="field field-wide"><span class="label">${label}</span>
    <textarea data-field="${fieldName}" rows="3" placeholder="${esc(placeholder)}">${esc(value)}</textarea></label>`;
}

async function showEdit(id) {
  let d = state.debriefs.find((x) => x.id === id);
  if (!d) d = await db.get('debriefs', id);
  if (!d) { toast('Debrief not found.'); return go('#/'); }
  state.current = structuredClone(d);
  renderEdit();
}

function renderEdit() {
  const d = state.current;
  setTopbar(`<a class="btn btn-ghost" href="#/" data-testid="done">‹ Done</a>
    <span class="title">${esc(d.session)} · Run ${esc(d.run ?? '')}</span>
    <span id="save-status" class="save-status" aria-live="polite">Saved</span>`);

  const knownEvents = distinctValues(state.debriefs, 'event');
  const knownCars = [...new Set([...CARS, ...distinctValues(state.debriefs, 'car')])];
  const trackOptions = state.tracks.map((t) => `<option value="${esc(t.id)}" ${t.id === d.trackId ? 'selected' : ''}>${esc(t.name)}</option>`).join('');
  const lostCount = Object.values(d.corners || {}).filter((c) => c?.lostTime).length;

  setMain(`<form id="edit" class="edit" autocomplete="off" onsubmit="return false">
    <section class="card-section">
      <h2>Run</h2>
      <div class="grid">
        <label class="field"><span class="label">Date</span><input type="date" data-field="date" value="${esc(d.date)}"></label>
        <label class="field"><span class="label">Time</span><input type="time" data-field="time" value="${esc(d.time)}"></label>
        <label class="field"><span class="label">Event</span><input data-field="event" list="dl-events" value="${esc(d.event)}" placeholder="e.g. LMP3 Rookie Test" autocapitalize="words"></label>
        <label class="field"><span class="label">Track</span>
          <select data-field="trackId" data-testid="track-select"><option value="">– choose –</option>${trackOptions}</select></label>
        <label class="field field-wide"><span class="label">Car</span><input data-field="car" list="dl-cars" value="${esc(d.car)}" placeholder="e.g. Ligier JS P320 (LMP3)"></label>
      </div>
      <datalist id="dl-events">${knownEvents.map((v) => `<option value="${esc(v)}">`).join('')}</datalist>
      <datalist id="dl-cars">${knownCars.map((v) => `<option value="${esc(v)}">`).join('')}</datalist>
      ${field('Session', seg('session', SESSIONS, d.session, { label: 'Session' }), 'field-wide')}
      <div class="grid grid-3">
        ${field('Run / stint', stepper('run', d.run, 'Run', { min: 1 }))}
        ${field('Laps', stepper('laps', d.laps, 'Laps'))}
        ${field('Position', stepper('position', d.position, 'Position', { min: 1 }))}
      </div>
      <div class="grid">
        <label class="field"><span class="label">Best lap <small>m:ss.sss</small></span>
          <input data-field="bestLap" data-type="lap" inputmode="decimal" class="mono big-input" placeholder="1:42.345" value="${esc(formatLapTime(d.bestLap))}">
          <small class="hint" data-hint="bestLap"></small></label>
        ${field('Best lap on lap #', stepper('bestLapNo', d.bestLapNo, 'Best lap number', { min: 1 }))}
      </div>
    </section>

    <section class="card-section">
      <h2>Conditions</h2>
      ${field('Weather', seg('weather', WEATHER, d.weather, { label: 'Weather' }), 'field-wide')}
      <div class="grid">
        <label class="field"><span class="label">Air °C</span><input data-field="airTemp" data-type="num" inputmode="decimal" value="${esc(d.airTemp ?? '')}"></label>
        <label class="field"><span class="label">Track °C</span><input data-field="trackTemp" data-type="num" inputmode="decimal" value="${esc(d.trackTemp ?? '')}"></label>
      </div>
      ${field('Track', seg('trackCondition', CONDITIONS, d.trackCondition, { label: 'Track condition' }), 'field-wide')}
    </section>

    <section class="card-section">
      <h2>Feel</h2>
      ${field('Overall', rating('overall', d.overall, 10, 'Overall'), 'field-wide')}
      ${field('Confidence', rating('confidence', d.confidence, 10, 'Confidence'), 'field-wide')}
      ${field('Physical', rating('physical', d.physical, 10, 'Physical'), 'field-wide')}
      ${field('Mental', rating('mental', d.mental, 10, 'Mental'), 'field-wide')}
      <h3>Balance</h3>
      ${PHASES.map((p) => field(p, seg(`balance.${p.toLowerCase()}`, BALANCE, d.balance?.[p.toLowerCase()], { cls: 'seg-balance', label: `Balance ${p}` }), 'field-wide')).join('')}
      <div class="grid">
        ${field('Braking <small>1 poor – 5 great</small>', rating('braking', d.braking, 5, 'Braking'))}
        ${field('Traction <small>1 poor – 5 great</small>', rating('traction', d.traction, 5, 'Traction'))}
      </div>
    </section>

    <section class="card-section">
      <h2>Notes <small>tap the mic on the keyboard to dictate</small></h2>
      ${textarea('wentWell', 'What went well', d.wentWell)}
      ${textarea('improve', 'What to improve', d.improve)}
      ${textarea('goals', 'Goals for next run', d.goals)}
      ${textarea('questions', 'Questions for engineer', d.questions)}
    </section>

    <section class="card-section" id="corners">
      <h2>Corners ${lostCount ? `<span class="pill pill-warn">${lostCount} lost time</span>` : ''}</h2>
      ${cornersHtml(d)}
    </section>

    <section class="card-section actions-col">
      <button type="button" class="btn btn-big" data-action="copy">Copy as text</button>
      <button type="button" class="btn btn-big" data-action="share">Share…</button>
      <button type="button" class="btn btn-big" data-action="print">Print / PDF</button>
      <button type="button" class="btn btn-big" data-action="next-from">Next run (copy event, track, car)</button>
      <button type="button" class="btn btn-big btn-danger" data-action="delete">Delete this debrief</button>
    </section>
  </form>`);
}

function cornersHtml(d) {
  const track = trackById(d.trackId);
  if (!track) return `<p class="muted">Choose a track above to see its corners.</p>`;
  const verify = track.verify && !track.edited ? `<p class="muted small">Corner numbering for this track differs between sources – check it against the track map and fix it under <a href="#/tracks/${esc(track.id)}">Tracks</a>.</p>` : '';
  return `${verify}<div class="corners">${track.corners.map((c) => {
    const v = d.corners?.[c.n] || {};
    const summary = [v.balance ? `${v.balance}${v.phase ? ` (${v.phase.toLowerCase()})` : ''}` : '', v.lostTime ? 'Lost time' : '', v.note ? '✎' : '']
      .filter(Boolean).join(' · ');
    return `<details class="corner ${cornerHasData(v) ? 'has-data' : ''} ${v.lostTime ? 'lost' : ''}" data-corner="${esc(c.n)}">
      <summary><span class="corner-name">${esc(cornerLabel(c))}</span><span class="corner-sum">${esc(summary)}</span></summary>
      <div class="corner-body">
        ${field('Balance', seg(`corners.${esc(c.n)}.balance`, BALANCE, v.balance, { cls: 'seg-balance', label: 'Corner balance' }), 'field-wide')}
        ${field('Phase', seg(`corners.${esc(c.n)}.phase`, PHASES, v.phase, { label: 'Corner phase' }), 'field-wide')}
        <button type="button" class="btn toggle ${v.lostTime ? 'on' : ''}" data-field="corners.${esc(c.n)}.lostTime" data-toggle aria-pressed="${!!v.lostTime}">⏱ Lost time here</button>
        <label class="field field-wide"><span class="label">Note</span><textarea data-field="corners.${esc(c.n)}.note" rows="2">${esc(v.note || '')}</textarea></label>
      </div>
    </details>`;
  }).join('')}</div>`;
}

function setPath(obj, path, value) {
  const keys = path.split('.');
  if (keys.some((k) => k === '__proto__' || k === 'constructor' || k === 'prototype')) return;
  let o = obj;
  for (const k of keys.slice(0, -1)) { if (!o[k] || typeof o[k] !== 'object') o[k] = {}; o = o[k]; }
  const last = keys[keys.length - 1];
  if (value === null || value === '' || value === false) delete o[last]; else o[last] = value;
  if (path === 'balance' || keys[0] === 'balance') obj.balance = { entry: '', mid: '', exit: '', ...obj.balance };
}
function getPath(obj, path) { return path.split('.').reduce((o, k) => (o == null ? o : o[k]), obj); }

function readInput(el) {
  const t = el.dataset.type;
  const raw = el.value;
  if (t === 'int') { const n = parseInt(raw, 10); return Number.isFinite(n) ? n : null; }
  if (t === 'num') { const n = parseFloat(String(raw).replace(',', '.')); return Number.isFinite(n) ? n : null; }
  if (t === 'lap') { const ms = parseLapTime(raw); return Number.isNaN(ms) ? undefined : ms; }
  return raw;
}

function onEditInput(e) {
  const el = e.target;
  if (!state.current || !el.dataset?.field || el.tagName === 'BUTTON') return;
  const f = el.dataset.field;
  const v = readInput(el);
  if (el.dataset.type === 'lap') {
    const hint = $('[data-hint="bestLap"]');
    if (v === undefined) { hint.textContent = 'Use m:ss.sss, e.g. 1:42.345'; el.setAttribute('aria-invalid', 'true'); return; }
    hint.textContent = ''; el.removeAttribute('aria-invalid');
  }
  if (f.startsWith('corners.') || f.startsWith('balance.')) setPath(state.current, f, v);
  else state.current[f] = v === '' && ['event', 'car', 'date', 'time'].includes(f) ? '' : v;
  if (f === 'trackId') {
    const t = trackById(v);
    state.current.trackName = t ? t.name : '';
    $('#corners').innerHTML = `<h2>Corners</h2>${cornersHtml(state.current)}`;
  }
  if (f.startsWith('corners.')) refreshCorner(f.split('.')[1]);
  scheduleSave();
}

function onLapBlur(e) {
  const el = e.target;
  if (el.dataset?.type === 'lap' && state.current && state.current.bestLap != null && el.getAttribute('aria-invalid') !== 'true') {
    el.value = formatLapTime(state.current.bestLap);
  }
}

function refreshCorner(n) {
  const det = $(`details[data-corner="${n}"]`);
  if (!det) return;
  const v = state.current.corners?.[n] || {};
  det.classList.toggle('has-data', cornerHasData(v));
  det.classList.toggle('lost', !!v.lostTime);
  det.querySelector('.corner-sum').textContent = [v.balance ? `${v.balance}${v.phase ? ` (${v.phase.toLowerCase()})` : ''}` : '', v.lostTime ? 'Lost time' : '', v.note ? '✎' : ''].filter(Boolean).join(' · ');
  // drop empty corner objects
  if (!cornerHasData(v) && !v.phase && state.current.corners) delete state.current.corners[n];
}

function onEditClick(e) {
  const btn = e.target.closest('button');
  if (!btn || !state.current) return;
  if (btn.classList.contains('seg-btn')) {
    const f = btn.dataset.field;
    const isNum = /^\d+$/.test(btn.dataset.value) && !f.startsWith('corners.');
    const value = isNum ? Number(btn.dataset.value) : btn.dataset.value;
    const cur = f.includes('.') ? getPath(state.current, f) : state.current[f];
    const next = String(cur ?? '') === String(value) && !['session', 'trackCondition'].includes(f) ? null : value;
    if (f.includes('.')) setPath(state.current, f, next); else state.current[f] = next ?? (f === 'weather' ? '' : null);
    $$('.seg-btn', btn.parentElement).forEach((b) => b.setAttribute('aria-pressed', String(next != null && b === btn)));
    if (f === 'session') $('.topbar .title').textContent = `${state.current.session} · Run ${state.current.run ?? ''}`;
    if (f.startsWith('corners.')) refreshCorner(f.split('.')[1]);
    scheduleSave();
    return;
  }
  if (btn.hasAttribute('data-toggle')) {
    const f = btn.dataset.field;
    const next = !getPath(state.current, f);
    setPath(state.current, f, next);
    btn.setAttribute('aria-pressed', String(next));
    btn.classList.toggle('on', next);
    refreshCorner(f.split('.')[1]);
    scheduleSave();
    return;
  }
  if (btn.dataset.step) {
    const f = btn.dataset.for;
    const input = $(`#f-${f}`);
    const min = Number(input.min || 0);
    const cur = parseInt(input.value, 10);
    const next = Number.isFinite(cur) ? Math.max(min, cur + Number(btn.dataset.step)) : Math.max(min, Number(btn.dataset.step) > 0 ? 1 : 0);
    input.value = next;
    state.current[f] = next;
    if (f === 'run') $('.topbar .title').textContent = `${state.current.session} · Run ${next}`;
    scheduleSave();
    return;
  }
  const action = btn.dataset.action;
  if (action === 'copy') return copyText();
  if (action === 'share') return shareText();
  if (action === 'print') return printDebrief();
  if (action === 'next-from') return flushSave().then(() => createRun(state.current));
  if (action === 'delete') return deleteCurrent();
}

async function copyText() {
  await flushSave();
  const text = debriefToText(state.current, trackById(state.current.trackId));
  try {
    await navigator.clipboard.writeText(text);
    toast('Copied. Paste it into Mail or WhatsApp.');
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.append(ta); ta.select(); ta.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    ta.remove();
    toast(ok ? 'Copied.' : 'Copy failed – use Share instead.');
  }
}

async function shareText() {
  await flushSave();
  const d = state.current;
  const text = debriefToText(d, trackById(d.trackId));
  if (navigator.share) {
    try { await navigator.share({ title: `Debrief ${d.trackName} ${d.session} run ${d.run}`, text }); } catch (err) { if (err.name !== 'AbortError') toast('Share failed.'); }
  } else copyText();
}

function printReportHtml(d) {
  const track = trackById(d.trackId);
  const r = (label, v) => (v === null || v === undefined || v === '' ? '' : `<tr><th>${label}</th><td>${esc(v)}</td></tr>`);
  const corners = cornerEntries(d, track);
  const block = (t, v) => (v ? `<h3>${t}</h3><p class="pre">${esc(v)}</p>` : '');
  return `<h1>Debrief – ${esc(d.trackName || 'Unknown track')}</h1>
    <p>${esc(d.date)} ${esc(d.time)} · ${esc(d.event)} · ${esc(d.session)} · Run ${esc(d.run ?? '')}</p>
    <table>
      ${r('Car', d.car)}${r('Laps', d.laps)}${r('Best lap', d.bestLap != null ? `${formatLapTime(d.bestLap)}${d.bestLapNo ? ` (lap ${d.bestLapNo})` : ''}` : '')}
      ${r('Position', d.position)}${r('Weather', d.weather)}${r('Air / track °C', [d.airTemp, d.trackTemp].map((x) => x ?? '–').join(' / '))}${r('Track', d.trackCondition)}
      ${r('Overall', d.overall != null ? `${d.overall}/10` : '')}${r('Confidence', d.confidence != null ? `${d.confidence}/10` : '')}
      ${r('Physical', d.physical != null ? `${d.physical}/10` : '')}${r('Mental', d.mental != null ? `${d.mental}/10` : '')}
      ${r('Balance entry / mid / exit', ['entry', 'mid', 'exit'].map((p) => d.balance?.[p] || '–').join(' / '))}
      ${r('Braking', d.braking != null ? `${d.braking}/5` : '')}${r('Traction', d.traction != null ? `${d.traction}/5` : '')}
    </table>
    ${block('What went well', d.wentWell)}${block('What to improve', d.improve)}${block('Goals for next run', d.goals)}${block('Questions for engineer', d.questions)}
    ${corners.length ? `<h3>Corners</h3><table>${corners.map(({ label, c }) => `<tr><th>${esc(label)}</th><td>${esc([c.balance ? `${c.balance}${c.phase ? ` (${c.phase.toLowerCase()})` : ''}` : '', c.lostTime ? 'LOST TIME' : '', c.note || ''].filter(Boolean).join(' – '))}</td></tr>`).join('')}</table>` : ''}`;
}

async function printDebrief() {
  await flushSave();
  $('#print-report').innerHTML = printReportHtml(state.current);
  window.print();
}

function confirmDialog(text, okLabel = 'Delete') {
  const dlg = $('#confirm');
  $('#confirm-text').textContent = text;
  $('#confirm-ok').textContent = okLabel;
  return new Promise((resolve) => {
    dlg.addEventListener('close', () => resolve(dlg.returnValue === 'ok'), { once: true });
    dlg.returnValue = '';
    dlg.showModal();
  });
}

async function deleteCurrent() {
  const d = state.current;
  if (!(await confirmDialog(`Delete debrief "${d.trackName || 'No track'} – ${d.session} run ${d.run}"? This cannot be undone.`))) return;
  clearTimeout(saveTimer); saveTimer = null;
  if (savePending) await savePending.catch(() => {});
  await db.deleteDebrief(d.id);
  state.debriefs = state.debriefs.filter((x) => x.id !== d.id);
  state.current = null;
  toast('Debrief deleted.');
  go('#/');
}

// ---------- backup ----------

function fmtDate(iso) {
  if (!iso) return 'never';
  const d = new Date(iso);
  return `${d.toLocaleDateString()} ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
}

function showBackup() {
  state.current = null;
  setTopbar(`<a class="btn btn-ghost" href="#/">‹ Back</a><span class="title">Backup</span><span></span>`);
  const n = unsavedCount(state.debriefs, state.lastExportAt);
  const canShareFiles = !!(navigator.canShare && navigator.canShare({ files: [new File(['{}'], 'x.json', { type: 'application/json' })] }));
  setMain(`<section class="card-section">
      <h2>Back up</h2>
      <p>Your debriefs live only on this iPad. Safari may delete them if the app is not used for a while or storage runs low – <b>back up after every session</b>.</p>
      <p class="muted">Last backup: <b data-testid="last-export">${esc(fmtDate(state.lastExportAt))}</b> · ${state.debriefs.length} debrief(s) · ${n} not backed up</p>
      <div class="actions-col">
        ${canShareFiles ? `<button class="btn btn-primary btn-big" data-action="export-share">Save backup to Files / iCloud…</button>` : ''}
        <button class="btn ${canShareFiles ? '' : 'btn-primary'} btn-big" data-action="export-download" data-testid="export-download">Download backup file</button>
      </div>
      <p class="muted small">In the share sheet choose <b>Save to Files</b> → iCloud Drive (e.g. a folder “Debrief”).</p>
    </section>
    <section class="card-section">
      <h2>Restore</h2>
      <p>Pick a backup file. Runs from the file are <b>added</b>; a run that exists in both keeps the newer version. Nothing is deleted.</p>
      <label class="btn btn-big file-btn">Import backup file…<input type="file" accept=".json,application/json" data-testid="import-file" hidden></label>
    </section>
    <section class="card-section">
      <h2>Status</h2>
      <ul class="status">
        <li>Storage protection: <b>${state.persisted === true ? 'on (persistent)' : state.persisted === false ? 'not granted – back up often' : 'unknown'}</b></li>
        <li>Offline: <b data-offline>${offlineText()}</b></li>
        <li>Version: <b>${APP_VERSION}</b></li>
      </ul>
    </section>`);
}

async function exportData(mode) {
  if (saveTimer) await flushSave();
  const debriefs = await db.listDebriefs();
  const tracks = await db.listCustomTracks();
  const json = JSON.stringify(buildExport(debriefs, tracks), null, 1);
  const name = exportFileName();
  const file = new File([json], name, { type: 'application/json' });
  if (mode === 'share') {
    try {
      await navigator.share({ files: [file], title: name });
    } catch (err) {
      if (err.name === 'AbortError') return toast('Backup cancelled.');
      toast('Share failed – try Download instead.');
      return;
    }
  } else {
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
  state.lastExportAt = new Date().toISOString();
  await db.setMeta('lastExportAt', state.lastExportAt);
  toast(`Backup saved: ${name}`);
  if (location.hash.startsWith('#/backup')) showBackup();
}

async function importFile(file) {
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch {
    return toast('This file is not valid JSON.');
  }
  let parsed;
  try { parsed = validateImport(data); } catch (err) { return toast(err.message); }
  const existing = await db.listDebriefs();
  const plan = planMerge(existing, parsed.debriefs);
  const storedTracks = await db.listCustomTracks();
  const trackPlan = planMerge(storedTracks.map((t) => ({ ...t, updatedAt: t.updatedAt || '' })), parsed.tracks);
  const ok = await confirmDialog(`Import: ${plan.added} new, ${plan.updated} updated, ${plan.unchanged} unchanged run(s)${trackPlan.toPut.length ? `, ${trackPlan.toPut.length} track(s)` : ''}. Continue?`, 'Import');
  if (!ok) return;
  await db.putMany('debriefs', plan.toPut);
  if (trackPlan.toPut.length) await db.putMany('tracks', trackPlan.toPut);
  await loadAll();
  toast(`Imported ${plan.added} new and ${plan.updated} updated run(s).`);
  go('#/');
}

// ---------- tracks ----------

function showTracks(id) {
  state.current = null;
  if (id) return showTrackEdit(id === 'new' ? null : id);
  setTopbar(`<a class="btn btn-ghost" href="#/">‹ Back</a><span class="title">Tracks</span><span></span>`);
  setMain(`<section class="card-section">
    <p class="muted">Tap a track to fix corner numbers or names. Marked ⚠ = numbering differs between sources, check the official map.</p>
    <ul class="cards">${state.tracks.map((t) => `<li><a class="card" href="#/tracks/${esc(t.id)}">
      <span class="card-main"><strong>${esc(t.name)}</strong> ${t.verify && !t.edited ? '⚠' : ''}</span>
      <span class="card-sub">${t.corners.length} corners${t.builtin ? (t.edited ? ' · edited' : '') : ' · custom'}</span></a></li>`).join('')}</ul>
    <a class="btn btn-primary btn-big" href="#/tracks/new">+ Add track</a>
  </section>`);
}

function showTrackEdit(id) {
  const t = id ? trackById(id) : { id: '', name: '', corners: [], builtin: false };
  if (!t) return go('#/tracks');
  setTopbar(`<a class="btn btn-ghost" href="#/tracks">‹ Tracks</a><span class="title">${id ? esc(t.name) : 'New track'}</span><span></span>`);
  setMain(`<form class="card-section" id="track-form" onsubmit="return false">
    <label class="field field-wide"><span class="label">Name</span><input name="name" value="${esc(t.name)}" required ${t.builtin ? 'readonly' : ''}></label>
    <label class="field field-wide"><span class="label">Corners – one per line (“1 La Source”), or just the number of corners</span>
      <textarea name="corners" rows="12" class="mono">${esc(cornersToText(t.corners))}</textarea></label>
    <div class="actions-col">
      <button class="btn btn-primary btn-big" data-action="save-track">Save track</button>
      ${t.builtin && t.edited ? `<button class="btn btn-big" data-action="reset-track">Reset to built-in list</button>` : ''}
      ${!t.builtin && id ? `<button class="btn btn-big btn-danger" data-action="delete-track">Delete track</button>` : ''}
    </div>
  </form>`);
  $('#track-form').addEventListener('click', async (e) => {
    const action = e.target.closest('button')?.dataset.action;
    if (!action) return;
    const form = $('#track-form');
    if (action === 'save-track') {
      const name = form.name.value.trim();
      const corners = parseCornerList(form.corners.value);
      if (!name) return toast('Enter a track name.');
      if (!corners.length) return toast('Enter at least one corner.');
      let newId = t.id;
      if (!newId) {
        newId = slugify(name);
        while (trackById(newId)) newId += '-2';
      }
      await db.saveTrack({ id: newId, name, country: t.country || '', lengthKm: t.lengthKm || null, corners, custom: !t.builtin, updatedAt: new Date().toISOString() });
    } else if (action === 'reset-track' || action === 'delete-track') {
      if (action === 'delete-track' && !(await confirmDialog(`Delete track "${t.name}"? Debriefs keep their notes.`))) return;
      await db.deleteTrack(t.id);
    }
    await loadAll();
    toast('Tracks updated.');
    go('#/tracks');
  });
}

// ---------- help ----------

function showHelp() {
  state.current = null;
  setTopbar(`<a class="btn btn-ghost" href="#/">‹ Back</a><span class="title">Help</span><span></span>`);
  setMain(`<section class="card-section prose">
    <h2>Install on iPad</h2>
    <ol>
      <li>Open this page in <b>Safari</b>.</li>
      <li>Tap <b>Share</b> → <b>Add to Home Screen</b> → Add.</li>
      <li>Open <b>Debrief</b> from the Home Screen once while online and wait until it says <b>Ready offline</b> at the bottom of the list.</li>
      <li>Always use the Home Screen app – it has its own storage, separate from Safari.</li>
    </ol>
    <h2>After every run</h2>
    <ol>
      <li><b>New run</b> (or <b>Next run</b> – copies event, track, car and adds 1 to the run number).</li>
      <li>Fill what you can – everything saves automatically.</li>
      <li>Corners: open a corner, set balance, phase, “Lost time here” and a note.</li>
      <li><b>Copy as text</b> or <b>Share…</b> for your engineer, <b>Print / PDF</b> for a clean sheet (Share → Print → pinch out → Save to Files).</li>
    </ol>
    <h2>Backups</h2>
    <p>Data stays only on this iPad. Go to <b>Backup</b> → <b>Save backup to Files / iCloud</b> after every session. To restore, use <b>Import backup file</b> – nothing gets deleted by an import.</p>
  </section>`);
}

// ---------- misc ----------

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3500);
}

function offlineText() {
  if (!('serviceWorker' in navigator)) return 'not supported';
  return state.offlineReady ? 'Ready offline' : 'Preparing offline…';
}
function updateOffline() {
  $$('[data-offline]').forEach((el) => { el.textContent = offlineText(); });
}

async function setupSW() {
  if (!('serviceWorker' in navigator)) return;
  try {
    await navigator.serviceWorker.register('sw.js', { scope: './' });
    await navigator.serviceWorker.ready;
    state.offlineReady = true;
    updateOffline();
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloaded || !hadController) return;
      reloaded = true;
      toast('App updated – it will use the new version next time you open it.');
    });
  } catch (err) {
    console.warn('SW registration failed', err);
  }
}
const hadController = !!navigator.serviceWorker?.controller;

// ---------- boot ----------

async function boot() {
  try {
    await loadAll();
  } catch (err) {
    setMain(`<p class="error">Storage is not available (${esc(err.message)}). Private browsing? Open the app from the Home Screen.</p>`);
    return;
  }
  state.persisted = await db.requestPersist();

  document.addEventListener('input', (e) => { if (e.target.closest('#edit')) onEditInput(e); });
  document.addEventListener('change', async (e) => {
    const el = e.target;
    if (el.closest('#edit') && el.tagName === 'SELECT') onEditInput(e);
    if (el.dataset.filter) {
      state.filters[el.dataset.filter] = el.value;
      await db.setMeta('filters', state.filters);
      showList();
    }
    if (el.matches('[data-testid="import-file"]') && el.files[0]) { await importFile(el.files[0]); el.value = ''; }
  });
  document.addEventListener('focusout', onLapBlur);
  document.addEventListener('click', async (e) => {
    if (e.target.closest('#edit')) return onEditClick(e);
    const action = e.target.closest('[data-action]')?.dataset.action;
    if (action === 'new') return createRun(null);
    if (action === 'next') return createRun(state.debriefs[0]);
    if (action === 'export-share') return exportData('share');
    if (action === 'export-download') return exportData('download');
  });
  // save before the iPad suspends the app
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && saveTimer) flushSave(); });
  window.addEventListener('pagehide', () => { if (saveTimer) flushSave(); });
  window.addEventListener('hashchange', route);
  window.addEventListener('afterprint', () => { $('#print-report').innerHTML = ''; });

  await route();
  setupSW();
}

// test hook
window.__debrief = { state, flushSave };
boot();
