// The JSON file for the engineer. It must stay byte-identical with the team's own web page,
// so nothing here may be "improved": same keys, same order, same trimming, same file name.

export const PHASES = [
  { key: 'anbremsen', label: 'Braking', short: 'Brk', minus: 'front locks', plus: 'rear nervous' },
  { key: 'einlenken', label: 'Turn-in', short: 'In', minus: 'understeer', plus: 'oversteer' },
  { key: 'mitte', label: 'Mid-corner', short: 'Mid', minus: 'understeer', plus: 'oversteer' },
  { key: 'ausgang', label: 'Corner exit', short: 'Exit', minus: 'understeer', plus: 'oversteer' },
  { key: 'traktion', label: 'Traction', short: 'Trac', minus: 'push', plus: 'wheelspin' },
];
export const BALANCE = [[-2, 'Bothers a lot'], [-1, 'Bothers'], [0, 'Neutral'], [1, 'Helps'], [2, 'Helps a lot']];
export const PHASE_MAX = 6;
export const BALANCE_MAX = 2;

/** What a single-line <input> does with a value: line breaks disappear. */
export const inputValue = (v) => String(v ?? '').replace(/[\r\n]/g, '');

export const sanitize = (s) => (s || '').trim().replace(/[^A-Za-z0-9-]+/g, '');

export const runValue = (session, run) => (session && session.run ? inputValue(run).trim() : '');

export function sessionLabel(session, run) {
  if (!session) return '';
  const r = runValue(session, run);
  return r ? `${session.label} run ${r}` : session.label;
}

export function sessionFilePart(session, run) {
  const base = (session && (session.file || session.label)) || '';
  return run ? `${base}-run${run}` : base;
}

export function buildFilename(event, sessionPart, code) {
  return `${(event || '').trim().replace(/\s+/g, '')}_${sanitize(sessionPart)}_${sanitize(code).toUpperCase()}_debrief.json`;
}

/** listed = taken from the team's driver list, used exactly as written there. Otherwise same as "Other…" on the team page. */
export function driverValues(driver) {
  const d = driver || {};
  if (d.listed) return { name: d.name || '', code: d.code || '' };
  return { name: inputValue(d.name).trim(), code: sanitize(inputValue(d.code)).toUpperCase() };
}

export const emptyRating = () => ({ anbremsen: 0, einlenken: 0, mitte: 0, ausgang: 0, traktion: 0, balance: 0, comment: '' });

/** head = { event, session: {label, file, run}, run, driver, car, date }; ratings = { [corner number]: rating } */
export function buildPayload(track, head, ratings) {
  const driver = driverValues(head.driver);
  return {
    event: inputValue(head.event).trim(),
    session: sessionLabel(head.session, head.run),
    driver: driver.name,
    car_number: inputValue(head.car).trim(),
    date: inputValue(head.date).trim(),
    track_id: track.track_id,
    track: track.track_name,
    corners: track.corners.map((c) => {
      const r = { ...emptyRating(), ...(ratings?.[c.number] || {}) };
      const out = { number: c.number, name: c.name || '' };
      for (const p of PHASES) out[p.key] = r[p.key];
      out.balance = r.balance;
      out.comment = (r.comment || '').trim();
      return out;
    }),
    driver_code: driver.code,
    run: runValue(head.session, head.run),
  };
}

export function buildFile(track, head, ratings) {
  return {
    name: buildFilename(inputValue(head.event), sessionFilePart(head.session, runValue(head.session, head.run)), driverValues(head.driver).code),
    text: JSON.stringify(buildPayload(track, head, ratings), null, 2),
  };
}

/** Same required fields as the team page; without them no file is made. */
export function missingFields(head) {
  const driver = driverValues(head.driver);
  const out = [];
  if (!inputValue(head.event).trim()) out.push('Event prefix');
  if (!head.session) out.push('Session');
  else if (head.session.run && !runValue(head.session, head.run)) out.push('Run number');
  if (!driver.name) out.push('Driver name');
  if (!driver.code) out.push('Driver code');
  return out;
}

// ---------- check of a finished file (used by the sender service) ----------

export const MAX_FILE_BYTES = 50000;
const TOP_KEYS = ['event', 'session', 'driver', 'car_number', 'date', 'track_id', 'track', 'corners', 'driver_code', 'run'];
const CORNER_KEYS = ['number', 'name', ...PHASES.map((p) => p.key), 'balance', 'comment'];
const sameKeys = (o, keys) => !!o && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).join('\n') === keys.join('\n');
const isText = (v, max, min = 0) => typeof v === 'string' && v.length >= min && v.length <= max;
const inRange = (v, max) => Number.isInteger(v) && v >= -max && v <= max;
// control characters, characters forbidden in file names, invisible and text-direction characters
const BAD_NAME = /[\u0000-\u001f\u007f-\u009f"\\/:*?<>|\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff\ud800-\udfff]/;

/** Returns '' when text + name are a valid debrief file, otherwise a short reason. */
export function checkFile(name, text) {
  let d;
  try { d = JSON.parse(text); } catch { return 'not JSON'; }
  if (!sameKeys(d, TOP_KEYS)) return 'unexpected keys';
  if (!isText(d.event, 200, 1) || !isText(d.session, 200, 1) || !isText(d.driver, 100, 1) || !isText(d.car_number, 20)
    || !isText(d.track_id, 100, 1) || !isText(d.track, 200, 1) || !isText(d.run, 10)) return 'bad header value';
  if (!isText(d.date, 10) || !/^(\d{4}-\d{2}-\d{2})?$/.test(d.date)) return 'bad date';
  if (!isText(d.driver_code, 20, 1) || !sanitize(d.driver_code)) return 'bad driver code';
  if (!Array.isArray(d.corners) || !d.corners.length || d.corners.length > 60) return 'bad corners';
  const seen = new Set();
  for (const c of d.corners) {
    if (!sameKeys(c, CORNER_KEYS)) return 'unexpected corner keys';
    if (!Number.isInteger(c.number) || c.number < 0 || c.number > 999 || seen.has(c.number)) return 'bad corner number';
    seen.add(c.number);
    if (!isText(c.name, 100) || !isText(c.comment, 20000)) return 'bad corner text';
    if (!PHASES.every((p) => inRange(c[p.key], PHASE_MAX)) || !inRange(c.balance, BALANCE_MAX)) return 'rating out of range';
  }
  if (JSON.stringify(d, null, 2) !== text) return 'different formatting';
  if (!isText(name, 200, 1) || BAD_NAME.test(name)) return 'bad file name';
  const start = `${d.event.trim().replace(/\s+/g, '')}_`;
  const end = `${d.run ? `-run${sanitize(d.run)}` : ''}_${sanitize(d.driver_code).toUpperCase()}_debrief.json`;
  if (!name.startsWith(start) || !name.endsWith(end) || name.length < start.length + end.length
    || !/^[A-Za-z0-9-]*$/.test(name.slice(start.length, name.length - end.length))) return 'file name does not match the content';
  return '';
}
