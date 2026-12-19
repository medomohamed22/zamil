/**
 * Browser image store (IndexedDB). Chats live in localStorage, which is too
 * small for images, so image data URLs (generated images and the user's
 * attached photos) are kept here by id and re-attached on load.
 * Temporary until images move to Supabase Storage.
 */

const DB_NAME = "zamil";
const STORE = "images";
const VERSION = 1;

let dbPromise: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(DB_NAME, VERSION);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  dbPromise.catch(() => {
    dbPromise = null;
  });
  return dbPromise;
}

function tx<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T | void> {
  return open().then(
    (db) =>
      new Promise<T | void>((resolve, reject) => {
        const t = db.transaction(STORE, mode);
        const req = fn(t.objectStore(STORE));
        t.oncomplete = () => resolve(req ? (req.result as T) : undefined);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error);
      }),
  );
}

export async function putImages(entries: { id: string; url: string }[]): Promise<void> {
  if (entries.length === 0) return;
  await tx("readwrite", (store) => {
    for (const e of entries) store.put(e.url, e.id);
  }).catch(() => {});
}

export async function getImages(ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (ids.length === 0) return out;
  const db = await open().catch(() => null);
  if (!db) return out;
  await new Promise<void>((resolve) => {
    const t = db.transaction(STORE, "readonly");
    const store = t.objectStore(STORE);
    for (const id of ids) {
      const r = store.get(id);
      r.onsuccess = () => {
        if (typeof r.result === "string") out.set(id, r.result);
      };
    }
    t.oncomplete = () => resolve();
    t.onerror = () => resolve();
  });
  return out;
}

export async function deleteImages(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await tx("readwrite", (store) => {
    for (const id of ids) store.delete(id);
  }).catch(() => {});
}

export async function clearImages(): Promise<void> {
  await tx("readwrite", (store) => store.clear()).catch(() => {});
}
