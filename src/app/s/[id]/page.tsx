import { Suspense } from "react";
import type { Metadata } from "next";
import { getShare } from "@/lib/server/media";
import { SharedChatView } from "@/components/SharedChatView";

export const metadata: Metadata = {
  title: "Zamil — shared chat",
  robots: { index: false, follow: false },
};

/** Read-only shared conversation (kept 30 days). */
export default function SharedPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<p className="p-10 text-center text-sm text-neutral-500">…</p>}>
      <Shared params={params} />
    </Suspense>
  );
}

async function Shared({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let chat = null;
  try {
    chat = await getShare(id);
  } catch {
    chat = null;
  }
  return <SharedChatView chat={chat} />;
}
