import type { Metadata } from "next";
import { PiCallback } from "@/components/PiCallback";

export const metadata: Metadata = { title: "Signing in — Zamil", robots: { index: false } };

export default function SignInCallbackPage() {
  return <PiCallback />;
}
