import { solvedOrder } from './puzzle.mjs';

const DATABASE = 'sandbox-photo-puzzle';
const SESSION_KEY = `${DATABASE}:tab`;
const STORE = 'progress';
const SLOT = 'active';
const VERSION = 1;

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
      tab = crypto.getRandomValues(new Uint32Array(4)).join('-');
      sessionStorage.setItem(SESSION_KEY, tab);
    }
  } catch {
    return;
  }
  const connection = openDatabase().catch(() => undefined);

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
        const value = { version: VERSION, tab, order, ratio, image };
        if (initialize) {
          // Showing the default sample in a new tab must not replace another tab's save.
          const request = store.get(SLOT);
          request.onsuccess = () => {
            if (isCurrent() && (!request.result?.tab || request.result.tab === tab)) store.put(value, SLOT);
          };
        } else {
          store.put(value, SLOT);
        }
      } catch {
        // Storage is best effort. A failed write leaves the in-memory puzzle playable.
      }
    },
  };
}
