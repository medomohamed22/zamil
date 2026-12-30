import type { Metadata } from "next";
import { BetaSignIn } from "@/components/BetaSignIn";
import { Landing } from "@/components/Landing";
import { isBeta } from "@/lib/edition";

export const metadata: Metadata = isBeta() ? { title: "Zamil — sign in" } : {
  title: "Zamil — your AI teammate on Pi",
  description: "Zamil is an AI assistant for Pioneers: it writes, searches the web, designs images, makes and previews PDF, Word, Excel and PowerPoint files, works with your Gmail and Calendar, and remembers what matters — in English and Arabic. Sign in with Pi.",
  alternates: { languages: { ar: "/ar" } },
};

export default function LandingPage() {
  if (isBeta()) return <div className="h-dvh"><BetaSignIn lang="en" /></div>;
  return <Landing lang="en" />;
}
