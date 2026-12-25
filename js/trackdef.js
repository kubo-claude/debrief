// Reads the team's track definition. Foreign text is handled as data only: nothing is evaluated,
// only known fields are taken over, and a value outside the limits is refused, never repaired.
import { inputValue } from './format.js';

export const MAX_SOURCE_CHARS = 4_000_000;
export const SESSIONS_FALLBACK = ['FP1', 'FP2', 'Quali', 'Race'].map((s) => ({ label: s, file: s, run: false }));

const fail = (msg) => { throw new Error(msg); };
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v, what, max, min = 0) => {
  if (typeof v !== 'string' || v.length < min || v.length > max) fail(`The file has an unexpected ${what}.`);
  return v;
};
const optional = (v, what, max) => (v === undefined || v === null ? '' : text(v, what, max));

/** Cuts out the balanced {...} that starts at `from`, respecting strings. */
function balancedObject(s, from) {
  let depth = 0;
  let inString = false;
  for (let i = from; i < s.length; i++) {
    const c = s[i];
    if (inString) {
      if (c === '\\') i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return s.slice(from, i + 1);
  }
  return fail('The track data in this file is cut off.');
}

/** The Apple shortcut hands the page over as Base64: plain text survives the clipboard, HTML may not. */
function unpackBase64(s) {
  const packed = s.replace(/\s+/g, '');
  if (packed.length < 200 || !/^[A-Za-z0-9+/]+={0,2}$/.test(packed)) return s;
  try {
    const bytes = Uint8Array.from(atob(packed), (c) => c.charCodeAt(0));
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch { return s; }
}

/** Accepts a saved team page (HTML), a *.trackdef.json, or either of them as Base64. Returns validated data. */
export function readTrackdef(source) {
  if (typeof source !== 'string') fail('Nothing to read.');
  if (source.length > MAX_SOURCE_CHARS) fail('This file is too big.');
  const s = unpackBase64(source).replace(/^\uFEFF/, '').trim();
  let json = s;
  if (!s.startsWith('{')) {
    const m = /\bTRACKDEF\s*=\s*(?=\{)/.exec(s);
    if (!m) fail('No track data found. Is it the debrief page from your engineer?');
    json = balancedObject(s, m.index + m[0].length);
  }
  let data;
  try { data = JSON.parse(json); } catch { fail('The track data in this file cannot be read.'); }
  return validateTrackdef(data);
}

export function validateTrackdef(t) {
  if (!isObj(t) || !Array.isArray(t.corners)) fail('This is not a track file.');
  if (t.schema !== undefined && t.schema !== 'trackdef/1') fail('This track file has a newer format. The app needs an update.');
  if (!t.corners.length || t.corners.length > 60) fail('The file has an unexpected number of corners.');
  const seen = new Set();
  const corners = t.corners.map((c) => {
    if (!isObj(c) || !Number.isInteger(c.number) || c.number < 0 || c.number > 999 || seen.has(c.number)) fail('The file has an unexpected corner number.');
    seen.add(c.number);
    const out = { number: c.number, name: optional(c.name, 'corner name', 100) };
    if (Number.isFinite(c.frac) && c.frac >= 0 && c.frac <= 1) out.frac = c.frac;
    return out;
  });
  const app = isObj(t.app) ? t.app : {};
  const sessions = Array.isArray(app.sessions) && app.sessions.length ? app.sessions : SESSIONS_FALLBACK;
  if (sessions.length > 40) fail('The file has too many sessions.');
  const drivers = Array.isArray(app.drivers) ? app.drivers : [];
  if (drivers.length > 60) fail('The file has too many drivers.');
  const car = Number.isFinite(app.car_number) ? String(app.car_number) : optional(app.car_number, 'car number', 20);
  return {
    track_id: text(t.track_id, 'track id', 100, 1),
    track_name: text(t.track_name, 'track name', 200, 1),
    variant: optional(t.variant, 'track variant', 100),
    corners,
    centerline: readCenterline(t.centerline),
    event_prefix: inputValue(optional(app.event_prefix, 'event prefix', 200)),
    car_number: inputValue(car),
    sessions: sessions.map((s) => {
      if (!isObj(s)) fail('The file has an unexpected session.');
      return { label: text(s.label, 'session name', 100, 1), file: optional(s.file, 'session name', 100), run: !!s.run };
    }),
    drivers: drivers.map((d) => {
      if (!isObj(d)) fail('The file has an unexpected driver.');
      return { name: text(d.name, 'driver name', 100, 1), code: text(d.code, 'driver code', 20, 1) };
    }),
  };
}

/** The outline is only a picture. When the file has none, corners are shown as a grid. */
function readCenterline(cl) {
  if (cl === undefined || cl === null) return null;
  const { lat, lon, frac } = isObj(cl) ? cl : {};
  if (![lat, lon, frac].every(Array.isArray) || lat.length < 3 || lat.length > 20000 || lon.length !== lat.length || frac.length !== lat.length) {
    fail('The track outline in this file is damaged.');
  }
  const ok = (list, min, max) => list.every((v) => typeof v === 'number' && v >= min && v <= max);
  if (!ok(lat, -90, 90) || !ok(lon, -180, 180) || !ok(frac, 0, 1)) fail('The track outline in this file is damaged.');
  return { lat: [...lat], lon: [...lon], frac: [...frac] };
}
