import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { PublishedPage } from "@/components/PublishedPage";
import { lockedPage } from "@/lib/lockedPage";
import { viewPage } from "@/lib/server/pages";

export const metadata: Metadata = { title: "Zamil", robots: { index: false, follow: false } };

/** A page someone made with Zamil and put on a public link. */
export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<p className="p-10 text-center text-sm text-neutral-500">…</p>}>
      <Load params={params} />
    </Suspense>
  );
}

async function Load({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  const page = await viewPage(id);
  return <PublishedPage id={id} title={page?.title ?? ""} html={page ? lockedPage(page.html) : null} />;
}
