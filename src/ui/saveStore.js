/**
 * Sparade spel i webbläsaren (IndexedDB, eftersom ett stort spel kan bli för
 * stort för localStorage). Listan (`info`) ligger för sig, så att menyn inte
 * behöver läsa in hela spelen.
 */
const DB_NAME = 'supcom-defense';

function open() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('info', { keyPath: 'id', autoIncrement: true });
      request.result.createObjectStore('data');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** Kör `run(info, data)` i en transaktion och löser med resultatet av den begäran den returnerar. */
async function transact(mode, run) {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(['info', 'data'], mode);
      const request = run(tx.objectStore('info'), tx.objectStore('data'));
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

/** Alla sparade spel, senaste först: { id, mapId, savedAt, elapsed, difficulty }. */
export const listSaves = async () => (await transact('readonly', (info) => info.getAll())).reverse();

export const addSave = (entry, game) => transact('readwrite', (info, data) => {
  const request = info.add(entry);
  request.onsuccess = () => data.put(game, request.result);
  return request;
});

export const readSave = (id) => transact('readonly', (_info, data) => data.get(id));

export const deleteSave = (id) => transact('readwrite', (info, data) => {
  data.delete(id);
  return info.delete(id);
});
