import type { Metadata } from "next";
import { AppDownload } from "@/components/AppDownload";

export const metadata: Metadata = {
  title: "Zamil for Android",
  description: "Download the Zamil app for Android: voice, notifications, share to Zamil, fingerprint lock and everything from the website.",
};

export default function AppPage() {
  return <AppDownload />;
}
