"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { finishPiRedirect } from "@/lib/client/pi";

/** Pi Sign-in lands here with the token in the URL fragment; we start our session and go to the chat. */
export function PiCallback() {
  const [error, setError] = useState("");
  useEffect(() => {
    finishPiRedirect()
      .then(() => window.location.replace("/chat"))
      .catch((e: unknown) => setError(e instanceof Error ? e.message : "failed"));
  }, []);
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-white px-6 text-center dark:bg-black">
      <p className="font-display text-4xl font-semibold">Zamil</p>
      {error ? (
        <>
          <p className="mt-4 text-sm text-red-600">
            {error === "access_denied" || error === "cancelled" ? "Sign-in was cancelled." : "Sign-in didn't complete. Please try again."}
          </p>
          <Link href="/chat" className="mt-6 rounded-full bg-black px-6 py-3 text-sm font-semibold text-white dark:bg-white dark:text-black">
            Back to Zamil
          </Link>
        </>
      ) : (
        <p className="mt-4 text-sm text-neutral-500">Signing you in with Pi…</p>
      )}
    </div>
  );
}
