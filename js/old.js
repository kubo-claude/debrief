// Records from version 1 (own notes: feelings, lap times, texts). They stay in their own store exactly as they were
// saved. Their scale (understeer / neutral / oversteer) is not the engineer's −6…+6, so they are never turned into
// ratings; the app shows them as readable text.

const PHASES = ['Entry', 'Mid', 'Exit'];
const has = (v) => v !== null && v !== undefined && v !== '';
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const pad = (v, len = 2) => String(v).padStart(len, '0');

export function formatLapTime(ms) {
  if (ms == null || !Number.isFinite(ms)) return '';
  const total = Math.round(ms);
  return `${Math.floor(total / 60000)}:${pad(Math.floor((total % 60000) / 1000))}.${pad(total % 1000, 3)}`;
}

const cornerHasData = (c) => isObj(c) && (!!c.balance || !!c.phase || !!c.lostTime || has(c.note));

/** Corners with data in track order, unknown numbers at the end. */
function cornerEntries(d, track) {
  const map = isObj(d.corners) ? d.corners : {};
  const names = new Map((track?.corners || []).map((c) => [String(c.n), c.name]));
  return Object.keys(map).filter((k) => cornerHasData(map[k]))
    .sort((a, b) => names.has(b) - names.has(a) || Number(a) - Number(b))
    .map((k) => ({ label: names.get(k) ? `T${k} ${names.get(k)}` : `T${k}`, c: map[k] }));
}

/** Everything that was written in an old record, as plain text. */
export function oldToText(d, track) {
  const L = [`DEBRIEF – ${d.trackName || 'Unknown track'} – ${d.session || 'Session'} Run ${d.run ?? '-'}`,
    `${d.date || ''} ${d.time || ''}${d.event ? ` – ${d.event}` : ''}`.trim(), ''];
  const line = (label, value) => { if (has(value)) L.push(`${label}: ${value}`); };
  line('Car', d.car);
  line('Laps', d.laps);
  if (has(d.bestLap)) L.push(`Best lap: ${formatLapTime(d.bestLap)}${has(d.bestLapNo) ? ` (lap ${d.bestLapNo})` : ''}`);
  line('Position', d.position);
  line('Conditions', [d.weather, has(d.airTemp) ? `air ${d.airTemp}°C` : '', has(d.trackTemp) ? `track ${d.trackTemp}°C` : '', d.trackCondition].filter(Boolean).join(', '));
  L.push('');
  const ratings = [['Overall', d.overall], ['Confidence', d.confidence], ['Physical', d.physical], ['Mental', d.mental]]
    .filter(([, v]) => has(v)).map(([k, v]) => `${k} ${v}/10`);
  if (ratings.length) L.push(`Ratings: ${ratings.join(' · ')}`);
  const bal = PHASES.map((p) => [p, d.balance?.[p.toLowerCase()]]).filter(([, v]) => v).map(([p, v]) => `${p} ${v}`);
  if (bal.length) L.push(`Balance: ${bal.join(' · ')}`);
  if (has(d.braking)) L.push(`Braking: ${d.braking}/5`);
  if (has(d.traction)) L.push(`Traction: ${d.traction}/5`);
  for (const [title, text] of [['What went well', d.wentWell], ['What to improve', d.improve], ['Goals for next run', d.goals], ['Questions for engineer', d.questions]]) {
    if (has(text)) L.push('', `${title}:`, String(text).trim());
  }
  const corners = cornerEntries(d, track);
  if (corners.length) {
    L.push('', 'Corners:');
    for (const { label, c } of corners) {
      const feel = c.balance ? (c.phase ? `${c.balance} (${String(c.phase).toLowerCase()})` : c.balance) : (c.phase || '');
      L.push(`- ${label}: ${[feel, c.lostTime ? 'LOST TIME' : '', has(c.note) ? String(c.note).trim() : ''].filter(Boolean).join(' – ')}`);
    }
  }
  return L.join('\n').replace(/\n{3,}/g, '\n\n');
}

/** Old record → what the app shows. `original` is the untouched record. */
export function convertOld(d, tracks = []) {
  return {
    id: String(d.id),
    title: `${d.trackName || 'No track'} · ${d.session || 'Session'} · run ${d.run ?? '-'}`,
    sub: [`${d.date || ''} ${d.time || ''}`.trim(), d.event, d.car].filter(Boolean).join(' · '),
    text: oldToText(d, tracks.find((t) => t.id === d.trackId)),
    sort: `${d.date || ''} ${d.time || ''}`,
    original: d,
  };
}

/** One damaged record must not stop the app: it is skipped here and stays untouched in the database. */
export function convertAll(list, tracks) {
  const notes = [];
  for (const d of list) {
    try { notes.push(convertOld(d, tracks)); } catch (err) { console.warn('Older note skipped', err); }
  }
  return { notes: notes.sort((a, b) => b.sort.localeCompare(a.sort)), skipped: list.length - notes.length };
}

// ---------- records from a file ----------

const text = (v) => (typeof v === 'string' || v === null ? v : '');
const number = (v) => (Number.isFinite(v) ? v : null);
const pick = (from, keys, read) => Object.fromEntries(keys.map((k) => [k, read(from[k])]));
const TEXTS = ['date', 'time', 'event', 'trackId', 'trackName', 'car', 'session', 'weather', 'trackCondition', 'wentWell', 'improve', 'goals', 'questions'];
const NUMBERS = ['run', 'laps', 'bestLap', 'bestLapNo', 'position', 'airTemp', 'trackTemp', 'overall', 'confidence', 'physical', 'mental', 'braking', 'traction'];

/** Old record rebuilt from known fields only; a value of a wrong type is dropped. The caller checks id and dates. */
export function cleanOld(d) {
  const corners = {};
  for (const [k, c] of Object.entries(isObj(d.corners) ? d.corners : {})) {
    if (/^\d{1,2}$/.test(k) && isObj(c)) corners[k] = { ...pick(c, ['balance', 'phase', 'note'], text), lostTime: c.lostTime === true };
  }
  return {
    ...pick(d, TEXTS, text), ...pick(d, NUMBERS, number), schemaVersion: 1,
    balance: pick(isObj(d.balance) ? d.balance : {}, ['entry', 'mid', 'exit'], text), corners,
  };
}

/** Track with usable corners only, or null when nothing usable is left. */
export function cleanTrack(t) {
  if (!isObj(t) || typeof t.id !== 'string' || !/^[\w-]{1,64}$/.test(t.id) || typeof t.name !== 'string' || !Array.isArray(t.corners)) return null;
  const corners = t.corners.filter((c) => isObj(c) && Number.isInteger(c.n) && c.n >= 1 && c.n <= 99 && typeof c.name === 'string').map((c) => ({ n: c.n, name: c.name }));
  if (!corners.length) return null;
  const out = { id: t.id, name: t.name, corners };
  for (const k of ['country', 'updatedAt']) if (typeof t[k] === 'string') out[k] = t[k];
  if (Number.isFinite(t.lengthKm)) out.lengthKm = t.lengthKm;
  for (const k of ['verify', 'custom']) if (typeof t[k] === 'boolean') out[k] = t[k];
  return out;
}
