import type { Metadata } from "next";
import ZamilAppLoader from "@/components/ZamilAppLoader";

export const metadata: Metadata = { title: "Zamil — المحادثة" };

export default function ChatPage() {
  return <ZamilAppLoader />;
}
