import * as SQLite from "expo-sqlite";
import type { ChatConversation } from "@/lib/agents";

/** Chats on the phone: one row per chat (JSON), newest first. */
const db = SQLite.openDatabaseSync("zamil.db");
db.execSync(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS chats (id TEXT PRIMARY KEY NOT NULL, updated_at INTEGER NOT NULL, data TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS chats_updated ON chats(updated_at DESC);
`);

export function loadChats(): ChatConversation[] {
  try {
    const rows = db.getAllSync<{ data: string }>("SELECT data FROM chats ORDER BY updated_at DESC");
    return rows.map((r) => JSON.parse(r.data) as ChatConversation).filter((c) => c && typeof c.id === "string");
  } catch {
    return [];
  }
}

export function saveChats(chats: ChatConversation[]) {
  if (!chats.length) return;
  db.withTransactionSync(() => {
    for (const c of chats) {
      db.runSync("INSERT OR REPLACE INTO chats (id, updated_at, data) VALUES (?, ?, ?)", c.id, c.updatedAt ?? 0, JSON.stringify(c));
    }
  });
}

export function deleteChats(ids?: string[]) {
  if (!ids) {
    db.runSync("DELETE FROM chats");
    return;
  }
  db.withTransactionSync(() => {
    for (const id of ids) db.runSync("DELETE FROM chats WHERE id = ?", id);
  });
}
