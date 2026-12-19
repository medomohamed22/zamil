"use client";

/** Show a short message at the bottom of the screen (see Toaster). */
export function toast(text: string, ms = 3500) {
  window.dispatchEvent(new CustomEvent("zamil-toast", { detail: { text, ms } }));
}
