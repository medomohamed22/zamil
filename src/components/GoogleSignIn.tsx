"use client";

import { useEffect, useRef, useState } from "react";
import { signInWithGoogleIdToken } from "@/lib/client/sync";
import type { UILang } from "@/lib/i18n";

interface GsiId {
  initialize: (o: Record<string, unknown>) => void;
  renderButton: (el: HTMLElement, o: Record<string, unknown>) => void;
}
declare global {
  interface Window {
    google?: { accounts?: { id?: GsiId } };
  }
}

const CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? "";
let scriptPromise: Promise<void> | null = null;

function loadGsi(): Promise<void> {
  if (window.google?.accounts?.id) return Promise.resolve();
  scriptPromise ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      scriptPromise = null;
      reject(new Error("gsi"));
    };
    document.head.appendChild(s);
  });
  return scriptPromise;
}

async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Google's own "Sign in with Google" button, run on our domain, so Google's
 * sheet names this site instead of the auth server. The ID token is handed to
 * Supabase. If Google's script can't load, `fallback` (redirect sign-in) shows.
 */
export function GoogleSignIn({ lang, fallback }: { lang: UILang; fallback: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(!CLIENT_ID);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!CLIENT_ID) return;
    let alive = true;
    void (async () => {
      try {
        await loadGsi();
        const id = window.google?.accounts?.id;
        if (!alive || !id || !ref.current) return;
        const raw = crypto.randomUUID();
        const hashed = await sha256Hex(raw);
        id.initialize({
          client_id: CLIENT_ID,
          nonce: hashed,
          ux_mode: "popup",
          use_fedcm_for_button: true,
          callback: async (res: { credential?: string }) => {
            if (!res.credential) return;
            const err = await signInWithGoogleIdToken(res.credential, raw);
            if (err && alive) setError(err);
          },
        });
        id.renderButton(ref.current, {
          type: "standard",
          theme: "outline",
          size: "large",
          shape: "pill",
          text: "continue_with",
          logo_alignment: "center",
          locale: lang,
          width: Math.min(ref.current.clientWidth || 240, 400),
        });
      } catch {
        if (alive) setFailed(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, [lang]);

  if (failed) return <>{fallback}</>;
  return (
    <div className="mb-1">
      <div ref={ref} className="flex min-h-11 w-full justify-center" />
      {error && <p className="mt-1 text-center text-[11px] text-red-600">{error}</p>}
    </div>
  );
}
