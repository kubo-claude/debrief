// Backup file: events, runs and the old records. Settings and the sender key are never part of it.
import { BALANCE_MAX, PHASE_MAX, PHASES } from './format.js';
import { validateTrackdef } from './trackdef.js';
import { cleanOld, cleanTrack } from './old.js';
import { localDate, localTime } from './model.js';

export const APP_ID = 'debrief';
export const SCHEMA_VERSION = 2;

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const goodId = (v) => typeof v === 'string' && /^[\w-]{1,64}$/.test(v);
const str = (v, max = 200) => (typeof v === 'string' ? v.slice(0, max) : '');
const iso = (v) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : new Date(0).toISOString());

export function buildBackup({ events, runs, debriefs, tracks }, now = new Date()) {
  return { app: APP_ID, schemaVersion: SCHEMA_VERSION, exportedAt: now.toISOString(), events, runs, debriefs, tracks };
}

export const backupName = (now = new Date()) => `debrief-backup-${localDate(now)}-${localTime(now).replace(':', '')}.json`;

/** Checks a track definition that already went through validateTrackdef once (from the sender or a backup). */
export const recheckDef = (def) => validateTrackdef(isObj(def)
  ? { ...def, app: { event_prefix: def.event_prefix, car_number: def.car_number, sessions: def.sessions, drivers: def.drivers } }
  : def);

const driver = (d) => ({ listed: d?.listed === true, name: str(d?.name, 100), code: str(d?.code, 20) });

function readEvent(e) {
  if (!isObj(e) || !goodId(e.id)) return null;
  try {
    return {
      id: e.id, createdAt: iso(e.createdAt), updatedAt: iso(e.updatedAt),
      source: ['link', 'file', 'paste', 'manual'].includes(e.source) ? e.source : 'manual',
      def: recheckDef(e.def), event: str(e.event), car: str(e.car, 20), driver: driver(e.driver),
    };
  } catch { return null; }
}

function readSend(s) {
  if (!isObj(s) || typeof s.text !== 'string') return null;
  // a send that was still running on the other device can have ended either way
  const state = s.state === 'sending' ? 'uncertain' : s.state;
  if (!['sent', 'shared', 'uncertain', 'failed'].includes(state)) return null;
  return { state, at: iso(s.at), name: str(s.name), text: s.text, hash: str(s.hash, 64), attempt: str(s.attempt, 64), note: str(s.note), final: true };
}

function readRun(r, events) {
  if (!isObj(r) || !goodId(r.id) || !isObj(r.head)) return null;
  const event = events.get(r.eventId);
  if (!event) return null;
  const s = r.head.session;
  const ratings = {};
  for (const c of event.def.corners) {
    const x = isObj(r.ratings) ? r.ratings[c.number] : null;
    if (!isObj(x)) continue;
    const num = (v, max) => (Number.isInteger(v) && Math.abs(v) <= max ? v : 0);
    ratings[c.number] = Object.fromEntries(PHASES.map((p) => [p.key, num(x[p.key], PHASE_MAX)]));
    ratings[c.number].balance = num(x.balance, BALANCE_MAX);
    ratings[c.number].comment = str(x.comment, 20000);
  }
  return {
    id: r.id, eventId: r.eventId, createdAt: iso(r.createdAt), updatedAt: iso(r.updatedAt),
    head: {
      event: str(r.head.event), run: str(r.head.run, 10), car: str(r.head.car, 20), driver: driver(r.head.driver),
      session: isObj(s) && str(s.label) ? { label: str(s.label, 100), file: str(s.file, 100), run: s.run === true } : { ...event.def.sessions[0] },
      date: /^\d{4}-\d{2}-\d{2}$/.test(r.head.date) ? r.head.date : '',
    },
    ratings,
    current: event.def.corners.some((c) => c.number === r.current) ? r.current : event.def.corners[0].number,
    send: readSend(r.send),
  };
}

/** Accepts backups of version 1 and 2. knownEvents = events already in the device. Throws a readable Error. */
export function readBackup(data, knownEvents = []) {
  if (!isObj(data) || data.app !== APP_ID) throw new Error('This file is not a Debrief backup.');
  if (!Number.isInteger(data.schemaVersion) || data.schemaVersion > SCHEMA_VERSION) throw new Error('This backup comes from a newer version of the app. Update the app first.');
  if (!Array.isArray(data.debriefs)) throw new Error('This backup is damaged.');
  const list = (v) => (Array.isArray(v) ? v : []);
  const events = list(data.events).map(readEvent).filter(Boolean);
  const byId = new Map([...knownEvents, ...events].map((e) => [e.id, e]));
  const runs = list(data.runs).map((r) => readRun(r, byId)).filter(Boolean);
  const debriefs = data.debriefs.filter((d) => isObj(d) && goodId(d.id))
    .map((d) => ({ ...cleanOld(d), id: d.id, createdAt: iso(d.createdAt), updatedAt: iso(d.updatedAt) }));
  const tracks = list(data.tracks).map(cleanTrack).filter(Boolean);
  const skipped = list(data.events).length + list(data.runs).length + data.debriefs.length - events.length - runs.length - debriefs.length;
  return { events, runs, debriefs, tracks, skipped };
}

const stamp = (d) => str(d.updatedAt);

/** Merge by id: new ones are added, a newer updatedAt replaces, the rest stays. Never deletes. */
export function planMerge(existing, incoming) {
  const byId = new Map(existing.map((d) => [d.id, d]));
  const toPut = incoming.filter((d) => !byId.has(d.id) || stamp(d) > stamp(byId.get(d.id)));
  const added = toPut.filter((d) => !byId.has(d.id)).length;
  return { toPut, added, updated: toPut.length - added, unchanged: incoming.length - toPut.length };
}

export const notBackedUp = (runs, lastBackupAt) => runs.filter((r) => !lastBackupAt || r.updatedAt > lastBackupAt).length;
