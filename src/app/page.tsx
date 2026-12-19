import type { Metadata } from "next";
import { Landing } from "@/components/Landing";

export const metadata: Metadata = {
  title: "Zamil — your AI teammate on Pi",
  description: "Zamil is an AI assistant for Pioneers: it writes, searches the web, designs images, makes and previews PDF, Word, Excel and PowerPoint files, works with your Gmail and Calendar, and remembers what matters — in English and Arabic. Sign in with Pi.",
  alternates: { languages: { ar: "/ar" } },
};

export default function LandingPage() {
  return <Landing lang="en" />;
}
