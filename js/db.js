// IndexedDB storage. Stores: debriefs (by id), tracks (custom/edited, by id), meta (key/value).
const DB_NAME = 'debrief';
const DB_VERSION = 1;

let dbPromise = null;

export function openDb(idb = globalThis.indexedDB) {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = idb.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('debriefs')) db.createObjectStore('debriefs', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('tracks')) db.createObjectStore('tracks', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => { db.close(); dbPromise = null; };
      resolve(db);
    };
    req.onerror = () => { dbPromise = null; reject(req.error); };
  });
  return dbPromise;
}

/** For tests: forget the cached connection. */
export function _reset() {
  if (dbPromise) dbPromise.then((db) => db.close()).catch(() => {});
  dbPromise = null;
}

async function tx(store, mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let result;
    Promise.resolve(fn(s)).then((r) => { result = r; }, reject);
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('Transaction aborted'));
  });
}

const reqP = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export const getAll = (store) => tx(store, 'readonly', (s) => reqP(s.getAll()));
export const get = (store, key) => tx(store, 'readonly', (s) => reqP(s.get(key)));
export const put = (store, value) => tx(store, 'readwrite', (s) => { s.put(value); });
export const putMany = (store, values) => tx(store, 'readwrite', (s) => { for (const v of values) s.put(v); });
export const del = (store, key) => tx(store, 'readwrite', (s) => { s.delete(key); });

export const getMeta = (key) => tx('meta', 'readonly', (s) => reqP(s.get(key)));
export const setMeta = (key, value) => tx('meta', 'readwrite', (s) => { s.put(value, key); });

export const listDebriefs = () => getAll('debriefs');
export const saveDebrief = (d) => put('debriefs', d);
export const deleteDebrief = (id) => del('debriefs', id);
export const listCustomTracks = () => getAll('tracks');
export const saveTrack = (t) => put('tracks', t);
export const deleteTrack = (id) => del('tracks', id);

/** Ask the browser not to evict our data. Returns true/false/null (unsupported). */
export async function requestPersist() {
  try {
    if (!navigator.storage?.persist) return null;
    if (await navigator.storage.persisted()) return true;
    return await navigator.storage.persist();
  } catch {
    return null;
  }
}
