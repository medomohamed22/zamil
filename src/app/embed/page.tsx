import type { Metadata } from "next";
import { Embed } from "@/components/Embed";

export const metadata: Metadata = { title: "Zamil", robots: { index: false, follow: false } };

/** Zamil Studio for the Android app: one card, or a hidden helper, inside its web view. */
export default function Page() {
  return <Embed />;
}
