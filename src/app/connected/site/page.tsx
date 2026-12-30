import type { Metadata } from "next";
import { SiteReturn } from "@/components/SiteReturn";

export const metadata: Metadata = { title: "Connecting — Zamil", robots: { index: false, follow: false }, referrer: "no-referrer" };

/** A site's sign-in page sends the person back here. The page itself finishes, so it must be the same browser and account. */
export default function SiteReturnPage() {
  return <SiteReturn />;
}
