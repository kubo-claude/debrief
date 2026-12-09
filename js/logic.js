// Pure logic (no DOM, no storage) – tested with node --test.
export const SCHEMA_VERSION = 1;
export const APP_ID = 'debrief';

export const SESSIONS = ['Test', 'Practice', 'Qualifying', 'Race'];
export const CONDITIONS = ['Dry', 'Damp', 'Wet'];
export const WEATHER = ['Sunny', 'Cloudy', 'Overcast', 'Rain'];
export const BALANCE = ['Understeer', 'Neutral', 'Oversteer'];
export const PHASES = ['Entry', 'Mid', 'Exit'];
export const CARS = ['Ligier JS P320 (LMP3)', 'Clio Cup', 'Porsche 992 Cup', 'GT4'];

const uid = () =>
  globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

const pad = (v, len = 2) => String(v).padStart(len, '0');

export function todayParts(now = new Date()) {
  return {
    date: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
    time: `${pad(now.getHours())}:${pad(now.getMinutes())}`,
  };
}

/** "1:42.345", "1:42.3", "102.345", "1.42.345", "142345"? -> ms. Returns null for empty, NaN for invalid. */
export function parseLapTime(input) {
  if (input == null) return null;
  const s = String(input).trim().replace(',', '.');
  if (!s) return null;
  let m = s.match(/^(\d{1,2})[:.](\d{1,2})(?:\.(\d{1,3}))?$/);
  if (m && (s.includes(':') || m[3] !== undefined)) {
    const min = Number(m[1]);
    const sec = Number(m[2]);
    if (sec >= 60) return NaN;
    const frac = m[3] ? Number(m[3].padEnd(3, '0')) : 0;
    return (min * 60 + sec) * 1000 + frac;
  }
  m = s.match(/^(\d{1,3})(?:\.(\d{1,3}))?$/);
  if (m) {
    const frac = m[2] ? Number(m[2].padEnd(3, '0')) : 0;
    return Number(m[1]) * 1000 + frac;
  }
  return NaN;
}

export function formatLapTime(ms) {
  if (ms == null || !Number.isFinite(ms)) return '';
  const total = Math.round(ms);
  const min = Math.floor(total / 60000);
  const sec = Math.floor((total % 60000) / 1000);
  const milli = total % 1000;
  return `${min}:${pad(sec)}.${pad(milli, 3)}`;
}

export function newDebrief(overrides = {}, now = new Date()) {
  const iso = now.toISOString();
  const { date, time } = todayParts(now);
  return {
    id: uid(),
    schemaVersion: SCHEMA_VERSION,
    createdAt: iso,
    updatedAt: iso,
    date,
    time,
    event: '',
    trackId: '',
    trackName: '',
    car: '',
    session: 'Test',
    run: 1,
    laps: null,
    bestLap: null,
    bestLapNo: null,
    position: null,
    weather: '',
    airTemp: null,
    trackTemp: null,
    trackCondition: 'Dry',
    overall: null,
    confidence: null,
    physical: null,
    mental: null,
    balance: { entry: '', mid: '', exit: '' },
    braking: null,
    traction: null,
    wentWell: '',
    improve: '',
    goals: '',
    questions: '',
    corners: {},
    ...overrides,
  };
}

/** New run based on the previous one: same event/track/car/session/weather, run + 1, everything else empty. */
export function duplicateForNextRun(prev, now = new Date()) {
  return newDebrief(
    {
      event: prev.event,
      trackId: prev.trackId,
      trackName: prev.trackName,
      car: prev.car,
      session: prev.session,
      run: (Number(prev.run) || 0) + 1,
      weather: prev.weather,
      airTemp: prev.airTemp,
      trackTemp: prev.trackTemp,
      trackCondition: prev.trackCondition,
    },
    now,
  );
}

export function sortDebriefs(list) {
  return [...list].sort((a, b) =>
    `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`) || (b.updatedAt || '').localeCompare(a.updatedAt || ''));
}

export function filterDebriefs(list, { track = '', event = '', car = '' } = {}) {
  return list.filter((d) =>
    (!track || d.trackId === track || (!d.trackId && d.trackName === track)) &&
    (!event || d.event === event) &&
    (!car || d.car === car));
}

export function distinctValues(list, key) {
  return [...new Set(list.map((d) => d[key]).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

export function cornerLabel(corner) {
  return corner.name ? `T${corner.n} ${corner.name}` : `T${corner.n}`;
}

const has = (v) => v !== null && v !== undefined && v !== '';

/** Plain text for e-mail / messages to the engineer. */
export function debriefToText(d, track) {
  const L = [];
  const line = (label, value) => { if (has(value)) L.push(`${label}: ${value}`); };
  L.push(`DEBRIEF – ${d.trackName || 'Unknown track'} – ${d.session} Run ${d.run ?? '-'}`);
  L.push(`${d.date} ${d.time}${d.event ? ` – ${d.event}` : ''}`);
  L.push('');
  line('Car', d.car);
  line('Laps', d.laps);
  if (has(d.bestLap)) L.push(`Best lap: ${formatLapTime(d.bestLap)}${has(d.bestLapNo) ? ` (lap ${d.bestLapNo})` : ''}`);
  line('Position', d.position);
  const cond = [d.weather, has(d.airTemp) ? `air ${d.airTemp}°C` : '', has(d.trackTemp) ? `track ${d.trackTemp}°C` : '', d.trackCondition]
    .filter(Boolean).join(', ');
  line('Conditions', cond);
  L.push('');
  const ratings = [['Overall', d.overall], ['Confidence', d.confidence], ['Physical', d.physical], ['Mental', d.mental]]
    .filter(([, v]) => has(v)).map(([k, v]) => `${k} ${v}/10`);
  if (ratings.length) L.push(`Ratings: ${ratings.join(' · ')}`);
  const bal = d.balance || {};
  const balTxt = PHASES.map((p) => [p, bal[p.toLowerCase()]]).filter(([, v]) => v).map(([p, v]) => `${p} ${v}`);
  if (balTxt.length) L.push(`Balance: ${balTxt.join(' · ')}`);
  if (has(d.braking)) L.push(`Braking: ${d.braking}/5`);
  if (has(d.traction)) L.push(`Traction: ${d.traction}/5`);
  const block = (title, text) => { if (has(text)) { L.push(''); L.push(`${title}:`); L.push(String(text).trim()); } };
  block('What went well', d.wentWell);
  block('What to improve', d.improve);
  block('Goals for next run', d.goals);
  block('Questions for engineer', d.questions);
  const corners = cornerEntries(d, track);
  if (corners.length) {
    L.push('');
    L.push('Corners:');
    for (const { label, c } of corners) {
      const parts = [];
      if (c.balance) parts.push(c.phase ? `${c.balance} (${c.phase.toLowerCase()})` : c.balance);
      if (c.lostTime) parts.push('LOST TIME');
      if (has(c.note)) parts.push(String(c.note).trim());
      L.push(`- ${label}: ${parts.join(' – ')}`);
    }
  }
  return L.join('\n');
}

export function cornerHasData(c) {
  return !!c && (!!c.balance || !!c.lostTime || has(c.note?.trim?.() ?? c.note));
}

/** Corners with data, in track order (unknown numbers at the end). */
export function cornerEntries(d, track) {
  const map = d.corners || {};
  const known = track?.corners || [];
  const out = [];
  const seen = new Set();
  for (const corner of known) {
    const c = map[corner.n];
    seen.add(String(corner.n));
    if (cornerHasData(c)) out.push({ label: cornerLabel(corner), n: corner.n, c });
  }
  for (const [k, c] of Object.entries(map)) {
    if (!seen.has(k) && cornerHasData(c)) out.push({ label: `T${k}`, n: Number(k), c });
  }
  return out;
}

// ---------- Backup ----------

export function buildExport(debriefs, tracks, now = new Date()) {
  return {
    app: APP_ID,
    schemaVersion: SCHEMA_VERSION,
    exportedAt: now.toISOString(),
    debriefs,
    tracks,
  };
}

export function exportFileName(now = new Date()) {
  const { date, time } = todayParts(now);
  return `debrief-backup-${date}-${time.replace(':', '')}.json`;
}

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);

/** Validates a parsed backup. Throws Error with a readable message. Returns { debriefs, tracks }. */
export function validateImport(data) {
  if (!isObj(data) || data.app !== APP_ID) throw new Error('This file is not a Debrief backup.');
  if (typeof data.schemaVersion !== 'number' || data.schemaVersion > SCHEMA_VERSION) {
    throw new Error('This backup comes from a newer version of the app. Update the app first.');
  }
  if (!Array.isArray(data.debriefs)) throw new Error('Backup has no debriefs list.');
  const debriefs = data.debriefs.filter((d) => isObj(d) && typeof d.id === 'string' && d.id)
    .map((d) => {
      const created = new Date(d.createdAt);
      const out = { ...newDebrief({}, Number.isNaN(created.getTime()) ? new Date() : created), ...d };
      out.corners = cleanCorners(d.corners);
      out.balance = { entry: '', mid: '', exit: '', ...(isObj(d.balance) ? d.balance : {}) };
      return out;
    });
  const tracks = Array.isArray(data.tracks)
    ? data.tracks.filter((t) => isObj(t) && typeof t.id === 'string' && /^[a-z0-9-]{1,60}$/.test(t.id) && typeof t.name === 'string' && Array.isArray(t.corners))
      .map((t) => ({
        ...t,
        corners: t.corners.filter((c) => isObj(c) && Number.isInteger(c.n) && c.n > 0 && c.n < 100)
          .map((c) => ({ n: c.n, name: typeof c.name === 'string' ? c.name : '' })),
      }))
      .filter((t) => t.corners.length)
    : [];
  return { debriefs, tracks, skipped: data.debriefs.length - debriefs.length };
}

/** Keeps only corners keyed by a number 1–99 with known fields. */
export function cleanCorners(corners) {
  const out = {};
  if (!isObj(corners)) return out;
  for (const [k, c] of Object.entries(corners)) {
    if (!/^\d{1,2}$/.test(k) || !isObj(c)) continue;
    const v = {};
    if (typeof c.balance === 'string' && c.balance) v.balance = c.balance;
    if (typeof c.phase === 'string' && c.phase) v.phase = c.phase;
    if (c.lostTime === true) v.lostTime = true;
    if (typeof c.note === 'string' && c.note) v.note = c.note;
    out[k] = v;
  }
  return out;
}

/** Merge by id: new ones are added, newer updatedAt replaces, older/equal is kept. Never deletes. */
export function planMerge(existing, incoming) {
  const byId = new Map(existing.map((d) => [d.id, d]));
  const toPut = [];
  let added = 0, updated = 0, unchanged = 0;
  for (const d of incoming) {
    const cur = byId.get(d.id);
    if (!cur) { toPut.push(d); added++; }
    else if ((d.updatedAt || '') > (cur.updatedAt || '')) { toPut.push(d); updated++; }
    else unchanged++;
  }
  return { toPut, added, updated, unchanged };
}

/** How many debriefs changed since the last export. */
export function unsavedCount(debriefs, lastExportAt) {
  if (!lastExportAt) return debriefs.length;
  return debriefs.filter((d) => (d.updatedAt || '') > lastExportAt).length;
}

export function slugify(name) {
  return String(name).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'track';
}

/** "15" -> 15 numbered corners; or lines "1 La Source" / "La Source" -> corners. */
export function parseCornerList(text) {
  const s = String(text || '').trim();
  if (/^\d{1,2}$/.test(s)) return Array.from({ length: Number(s) }, (_, i) => ({ n: i + 1, name: '' }));
  return s.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l, i) => {
    const m = l.match(/^T?(\d{1,2})[.):\s-]*\s*(.*)$/i);
    return m ? { n: Number(m[1]), name: m[2].trim() } : { n: i + 1, name: l };
  });
}

export function cornersToText(corners) {
  return corners.map((c) => (c.name ? `${c.n} ${c.name}` : `${c.n}`)).join('\n');
}
