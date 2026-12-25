// Events and runs: pure logic without DOM or storage.
import { buildFile, emptyRating, inputValue, PHASES, sessionLabel } from './format.js';

export const uid = () => globalThis.crypto.randomUUID();
const pad = (v) => String(v).padStart(2, '0');
export const localDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const localTime = (d = new Date()) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

// ---------- driver ----------

const EXTRA = { ł: 'l', ø: 'o', đ: 'd', ß: 'ss', æ: 'ae', œ: 'oe', ı: 'i' };
export const plain = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[łøđßæœı]/g, (c) => EXTRA[c]).trim();
const words = (s) => plain(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** Index of the driver in the team's list: surname first, then code. -1 when missing or not clear. */
export function findDriver(drivers, profile) {
  const mine = words(profile?.name);
  const code = plain(profile?.code);
  const surname = mine[mine.length - 1];
  const all = drivers.map((d, i) => ({ i, words: words(d.name), code: plain(d.code) }));
  if (surname) {
    const byName = all.filter((d) => d.words.includes(surname));
    if (byName.length === 1) return byName[0].i;
    if (byName.length > 1) {
      const both = byName.filter((d) => code && d.code === code);
      return both.length === 1 ? both[0].i : -1;
    }
  }
  const byCode = all.filter((d) => code && d.code === code);
  return byCode.length === 1 ? byCode[0].i : -1;
}

/** The driver used in the file: exactly as in the team's list, or the saved name and code. */
export function pickDriver(def, profile, index = findDriver(def.drivers, profile)) {
  const d = def.drivers[index];
  return d ? { listed: true, name: d.name, code: d.code } : { listed: false, name: profile?.name || '', code: profile?.code || '' };
}

// ---------- events ----------

export function newEvent({ def, source, profile, event, car, driver }, now = new Date()) {
  const iso = now.toISOString();
  return {
    id: uid(), createdAt: iso, updatedAt: iso, source, // link | file | paste | manual
    def,
    event: event ?? def.event_prefix,
    car: car ?? (def.car_number || profile?.car || ''),
    driver: driver ?? pickDriver(def, profile),
  };
}

/** The same link loaded again must not split the runs into two events. */
export const sameEvent = (a, b) =>
  JSON.stringify([a.def, a.event, a.car, a.driver]) === JSON.stringify([b.def, b.event, b.car, b.driver]);

// ---------- runs ----------

const sameSession = (a, b) => !!a && !!b && a.label === b.label && a.file === b.file;

/** Runs of the same event, also when the engineer sent a corrected link in the meantime. */
export const relatedRuns = (event, events, runs) => {
  const ids = new Set(events.filter((e) => e.def.track_id === event.def.track_id && e.event === event.event).map((e) => e.id));
  ids.add(event.id);
  return runs.filter((r) => ids.has(r.eventId));
};

export function suggestNext(def, runs, now = new Date()) {
  const date = localDate(now);
  const today = runs.filter((r) => r.head.date === date).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const last = today[today.length - 1];
  const runNo = (i) => {
    const used = today.filter((r) => sameSession(r.head.session, def.sessions[i])).map((r) => parseInt(r.head.run, 10) || 0);
    return String(Math.max(0, ...used) + 1);
  };
  const find = (re) => def.sessions.findIndex((s) => re.test(s.label));
  const afternoon = now.getHours() >= 13 ? find(/afternoon/i) : -1;
  let index = last ? def.sessions.findIndex((s) => sameSession(s, last.head.session)) : 0;
  if (index < 0) index = 0;
  if (afternoon >= 0 && /morning/i.test(def.sessions[index].label)) index = afternoon;
  else if (last && !def.sessions[index].run && index + 1 < def.sessions.length) index++;
  return { sessionIndex: index, run: def.sessions[index].run ? runNo(index) : '', date };
}

export function newRun(event, { session, run, date }, now = new Date()) {
  const iso = now.toISOString();
  return {
    id: uid(), eventId: event.id, createdAt: iso, updatedAt: iso,
    head: { event: event.event, session: { ...session }, run: session.run ? run : '', driver: { ...event.driver }, car: event.car, date },
    ratings: {},
    current: event.def.corners[0].number,
    send: null,
  };
}

export const ratingOf = (run, n) => ({ ...emptyRating(), ...(run.ratings[n] || {}) });
export const isFilled = (r) => !!r && (PHASES.some((p) => r[p.key]) || !!r.balance || !!(r.comment || '').trim());
export const filledCorners = (run, def) => def.corners.filter((c) => isFilled(run.ratings[c.number])).map((c) => c.number);
export const fileOf = (run, def) => buildFile(def, run.head, run.ratings);

/** Another run that would produce the same file name (the name has no date in it). */
export const sameNameRun = (run, def, runs) => runs.find((r) => r.id !== run.id && fileOf(r, def).name === fileOf(run, def).name);

// ---------- texts ----------

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
export const shortSession = (label) => cap(label.replace(/\s+session$/i, ''));
export function runTitle(head, short = false) {
  const label = head.session ? (short ? shortSession(head.session.label) : cap(sessionLabel({ ...head.session, run: false }))) : 'Run';
  return head.session?.run && head.run ? `${label} · run ${inputValue(head.run)}` : label;
}

const DAY = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });
export function dayText(date, now = new Date()) {
  if (date === localDate(now)) return 'Today';
  if (date === localDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))) return 'Yesterday';
  const d = new Date(`${date}T12:00:00`);
  return Number.isNaN(d.getTime()) ? 'No date' : DAY.format(d);
}

/** Pill in the list: { text, kind: 'ok' | 'warn' | 'bad' } */
export function sendPill(run, def) {
  const s = run.send;
  if (!s || s.state === 'noanswer') return { text: 'Draft', kind: 'warn' };
  const at = localTime(new Date(s.at));
  if (['sent', 'shared', 'uncertain'].includes(s.state) && s.text !== fileOf(run, def).text) return { text: 'Changed after sending', kind: 'warn' };
  if (s.state === 'sent') return { text: `Sent ${at}`, kind: 'ok' };
  if (s.state === 'shared') return { text: `Shared ${at}`, kind: 'ok' };
  if (s.state === 'uncertain') return { text: 'Uncertain', kind: 'bad' };
  if (s.state === 'failed') return { text: 'Failed', kind: 'bad' };
  return { text: 'Waiting', kind: 'warn' };
}
