// IndexedDB storage. Version 1 had debriefs, tracks and meta; version 2 only adds events and runs next to them.
// The upgrade never touches the old stores.
const DB_NAME = 'debrief';
const DB_VERSION = 2;

let dbPromise = null;

export function openDb(idb = globalThis.indexedDB) {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = idb.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      const need = (name, options) => { if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, options); };
      need('debriefs', { keyPath: 'id' });
      need('tracks', { keyPath: 'id' });
      need('meta');
      need('events', { keyPath: 'id' });
      need('runs', { keyPath: 'id' });
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => { db.close(); dbPromise = null; };
      resolve(db);
    };
    req.onblocked = () => reject(new Error('Debrief is open somewhere else. Close the other window and open it again'));
    req.onerror = () => { dbPromise = null; reject(req.error); };
  });
  return dbPromise;
}

/** For tests: forget the cached connection. */
export async function _reset() {
  if (dbPromise) (await dbPromise).close();
  dbPromise = null;
}

async function tx(store, mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    let result;
    Promise.resolve(fn(t.objectStore(store))).then((r) => { result = r; }, reject);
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

/** Ask the browser not to evict our data. Returns true/false/null (unsupported). */
export async function requestPersist() {
  try {
    if (!navigator.storage?.persist) return null;
    return (await navigator.storage.persisted()) || (await navigator.storage.persist());
  } catch {
    return null;
  }
}
