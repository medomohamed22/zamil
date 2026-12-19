"use client";

/** Open Polar checkout (upgrade) or the customer portal (manage). Returns an error key or null. */
export async function openBilling(kind: "checkout" | "portal", authHeader: () => Promise<Record<string, string>>): Promise<string | null> {
  try {
    const res = await fetch(`/api/billing/${kind}`, { method: "POST", headers: await authHeader() });
    const data = (await res.json()) as { url?: string; error?: string };
    if (res.ok && data.url) {
      window.location.href = data.url;
      return null;
    }
    return data.error ?? "failed";
  } catch {
    return "failed";
  }
}
