"use client";

import dynamic from "next/dynamic";

// Zamil renders only in the browser: it reads Date.now() and localStorage
// during initialisation, which must never run during prerendering.
const ZamilApp = dynamic(() => import("@/components/ZamilApp"), {
  ssr: false,
  loading: () => (
    <div className="flex h-dvh flex-col items-center justify-center bg-white">
      <p className="font-display text-5xl font-semibold">Zamil</p>
      <p className="mt-2 text-sm text-neutral-500">Your AI teammates, always working.</p>
    </div>
  ),
});

export default function ZamilAppLoader() {
  return <ZamilApp />;
}
