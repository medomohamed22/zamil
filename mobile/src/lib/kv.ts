import Storage from "expo-sqlite/kv-store";

/** Small settings on the device (SQLite key-value), read synchronously. */
export const kv = {
  get(key: string): string | null {
    try {
      return Storage.getItemSync(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string) {
    try {
      Storage.setItemSync(key, value);
    } catch {
      // Storage full: settings fall back to defaults.
    }
  },
  remove(key: string) {
    try {
      Storage.removeItemSync(key);
    } catch {
      // ignore
    }
  },
  getJSON<T>(key: string, fallback: T): T {
    const raw = kv.get(key);
    if (!raw) return fallback;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  },
  setJSON(key: string, value: unknown) {
    kv.set(key, JSON.stringify(value));
  },
};
