/**
 * Browser blob store (IndexedDB). Chats live in localStorage, which is too
 * small for images and documents, so image data URLs (generated images and
 * attached photos) and the text read from attached files are kept here by
 * key and re-attached on load. Temporary until Supabase Storage.
 */

const DB_NAME = "zamil";
const STORE = "images"; // keeps its original name so existing data stays readable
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

export type BlobValue = string | Blob;

/** Save entries; resolves false when the write failed (e.g. storage full). */
export async function putBlobs(entries: { id: string; url: BlobValue }[]): Promise<boolean> {
  if (entries.length === 0) return true;
  return tx("readwrite", (store) => {
    for (const e of entries) store.put(e.url, e.id);
  }).then(
    () => true,
    () => false,
  );
}

export async function getBlobs(ids: string[]): Promise<Map<string, BlobValue>> {
  const out = new Map<string, BlobValue>();
  if (ids.length === 0) return out;
  const db = await open().catch(() => null);
  if (!db) return out;
  await new Promise<void>((resolve) => {
    const t = db.transaction(STORE, "readonly");
    const store = t.objectStore(STORE);
    for (const id of ids) {
      const r = store.get(id);
      r.onsuccess = () => {
        if (typeof r.result === "string" || r.result instanceof Blob) out.set(id, r.result);
      };
    }
    t.oncomplete = () => resolve();
    t.onerror = () => resolve();
  });
  return out;
}

export async function deleteBlobs(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await tx("readwrite", (store) => {
    for (const id of ids) store.delete(id);
  }).catch(() => {});
}

/** Delete every entry with this prefix that is not in the list. */
export async function keepOnly(prefix: string, ids: string[]): Promise<void> {
  const keys = (await tx<IDBValidKey[]>("readonly", (s) => s.getAllKeys()).catch(() => [])) ?? [];
  const keep = new Set(ids);
  await deleteBlobs(keys.map(String).filter((k) => k.startsWith(prefix) && !keep.has(k)));
}

export async function clearBlobs(): Promise<void> {
  await tx("readwrite", (store) => store.clear()).catch(() => {});
}
