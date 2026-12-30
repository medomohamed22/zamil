"use client";

import { piAuthHeader } from "./pi";

/** One call about the person's connected sites. The error is a code. */
export async function siteCall<T>(body: Record<string, unknown>): Promise<T> {
  const res = await fetch("/api/sites", { method: "POST", headers: { "Content-Type": "application/json", ...piAuthHeader() }, body: JSON.stringify(body) });
  const d = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(d.error ?? "site_failed");
  return d;
}

/**
 * Open the site's sign-in page. The tab is opened at once (inside the press), because browsers block
 * tabs opened later; it can't touch this page.
 */
export async function connectSite(id: string, key?: string): Promise<{ opened: boolean; tools?: number }> {
  const tab = key === undefined ? window.open("about:blank", "_blank") : null;
  if (tab) tab.opener = null;
  try {
    const r = await siteCall<{ url?: string; site?: { tools: number } }>({ op: "start", id, ...(key ? { key } : {}) });
    if (!r.url) {
      tab?.close();
      return { opened: false, tools: r.site?.tools ?? 0 };
    }
    if (!/^https:\/\//.test(r.url)) throw new Error("no_sign_in_page");
    if (tab) tab.location.replace(r.url);
    else window.location.assign(r.url);
    return { opened: true };
  } catch (e) {
    tab?.close();
    throw e;
  }
}
