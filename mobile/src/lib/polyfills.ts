import * as Crypto from "expo-crypto";

// The website's shared helpers use crypto.getRandomValues / randomUUID.
const g = globalThis as unknown as { crypto?: { getRandomValues?: unknown; randomUUID?: unknown } };
if (!g.crypto) g.crypto = {};
if (typeof g.crypto.getRandomValues !== "function") {
  g.crypto.getRandomValues = <T extends ArrayBufferView>(arr: T) => Crypto.getRandomValues(arr as never) as T;
}
if (typeof g.crypto.randomUUID !== "function") g.crypto.randomUUID = () => Crypto.randomUUID();
