"use client";

/** Show a short message at the bottom of the screen (see Toaster), optionally with one action. */
export function toast(text: string, ms = 3500, action?: { label: string; run: () => void }) {
  window.dispatchEvent(new CustomEvent("zamil-toast", { detail: { text, ms, action } }));
}
