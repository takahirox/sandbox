import { solvedOrder } from './puzzle.mjs';

const DATABASE = 'sandbox-photo-puzzle';
const SESSION_KEY = `${DATABASE}:tab`;
const STORE = 'progress';
const SLOT = 'active';
const LATEST_SAVE = 'latest-save';
const VERSION = 1;

function createId() {
  return crypto.getRandomValues(new Uint32Array(4)).join('-');
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, VERSION);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onerror = request.onblocked = () => reject();
    request.onsuccess = () => {
      const database = request.result;
      database.onversionchange = () => database.close();
      resolve(database);
    };
  });
}

export function openProgress() {
  let tab;
  try {
    tab = sessionStorage.getItem(SESSION_KEY);
    if (!tab) {
      tab = createId();
      sessionStorage.setItem(SESSION_KEY, tab);
    }
  } catch {
    return;
  }
  const connection = openDatabase().catch(() => undefined);
  let restoredSaveId;

  return {
    async read() {
      try {
        const database = await connection;
        if (!database) return;
        const value = await new Promise((resolve, reject) => {
          const request = database.transaction(STORE).objectStore(STORE).get(SLOT);
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject();
        });
        restoredSaveId = value?.saveId;
        if (value?.tab === tab && value.version === VERSION && Array.isArray(value.order)
          && value.order.length === solvedOrder.length && solvedOrder.every(piece => value.order.includes(piece))) {
          return value;
        }
      } catch {
        // Missing or unreadable progress falls back to a fresh sample.
      }
    },

    async write({ order, ratio, image }, isCurrent, initialize) {
      try {
        const database = await connection;
        if (!database || !isCurrent()) return;
        const store = database.transaction(STORE, 'readwrite').objectStore(STORE);
        if (initialize) {
          // Startup can fill an empty slot or replace this tab's unchanged, unreadable save.
          const request = store.get(SLOT);
          request.onsuccess = () => {
            const saved = request.result;
            if (isCurrent() && (!saved?.tab || saved.tab === tab) && saved?.saveId === restoredSaveId) {
              store.put({ version: VERSION, tab, order, ratio: null, image: null }, SLOT);
            }
          };
          return;
        }

        // Reserve a place in IndexedDB's write order before waiting for the encoded photo.
        const saveId = createId();
        store.put(saveId, LATEST_SAVE);
        const savedImage = await image;
        if (savedImage === undefined || !isCurrent()) return;

        const saveStore = database.transaction(STORE, 'readwrite').objectStore(STORE);
        const latest = saveStore.get(LATEST_SAVE);
        latest.onsuccess = () => {
          if (!isCurrent() || latest.result !== saveId) return;
          saveStore.put({
            version: VERSION, tab, saveId, order, ratio: savedImage ? ratio : null, image: savedImage,
          }, SLOT);
        };
      } catch {
        // Storage is best effort. A failed write leaves the in-memory puzzle playable.
      }
    },
  };
}
