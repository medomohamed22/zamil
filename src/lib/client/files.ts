import type { ProducedFile } from "@/lib/agent/types";
import { miniAppId } from "@/lib/miniAppId";
import { piAuthHeader } from "./pi";

/** Bytes of a produced file: inline base64 first, else the stored (30-day) copy. */
export async function fileBlob(file: ProducedFile): Promise<Blob | null> {
  if (file.base64) {
    const bytes = Uint8Array.from(atob(file.base64), (c) => c.charCodeAt(0));
    return new Blob([bytes.buffer as ArrayBuffer], { type: file.mime });
  }
  const app = miniAppId(file);
  if (app) {
    const res = await fetch("/api/tasks", { method: "POST", headers: { "Content-Type": "application/json", ...piAuthHeader() }, body: JSON.stringify({ action: "mini_app", id: app }) }).catch(() => null);
    const d = res?.ok ? ((await res.json()) as { html?: string | null }) : null;
    return d?.html ? new Blob([d.html], { type: "text/html" }) : null;
  }
  if (file.url) {
    try {
      const res = await fetch(file.url);
      if (!res.ok) return null;
      return await res.blob();
    } catch {
      return null;
    }
  }
  return null;
}

export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** True when a stored copy has passed its 30-day expiry and there are no inline bytes. */
export function fileExpired(file: ProducedFile, now = Date.now()): boolean {
  if (file.base64) return false;
  if (!file.url) return true;
  return file.expiresAt ? Date.parse(file.expiresAt) < now : false;
}

/** Whole days left before a stored item expires (null when unknown). */
export function daysLeft(expiresAt: string | number | undefined, now = Date.now()): number | null {
  if (expiresAt === undefined) return null;
  const at = typeof expiresAt === "number" ? expiresAt : Date.parse(expiresAt);
  if (!Number.isFinite(at)) return null;
  return Math.max(0, Math.ceil((at - now) / 86_400_000));
}
