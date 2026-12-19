import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Connected — Zamil", robots: { index: false, follow: false } };

/** Where Composio sends the user after connecting an app (often in the system browser, outside Pi Browser). */
export default function ConnectedPage() {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-white px-6 text-center dark:bg-black">
      <div className="max-w-sm">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-black text-2xl text-white dark:bg-white dark:text-black" aria-hidden="true">
          ✓
        </div>
        <h1 className="mt-5 text-xl font-bold">App connected</h1>
        <p className="mt-2 text-sm text-neutral-500">You can close this page and go back to Zamil (in Pi Browser) to use it.</p>
        <h2 dir="rtl" className="mt-6 text-xl font-bold">تم توصيل التطبيق</h2>
        <p dir="rtl" className="mt-2 text-sm text-neutral-500">تقدر تقفل الصفحة دي وترجع لزميل (في Pi Browser) وتستخدمه.</p>
        <Link href="/chat" className="mt-6 inline-flex min-h-11 items-center rounded-full bg-black px-5 text-sm font-semibold text-white dark:bg-white dark:text-black">
          Zamil
        </Link>
      </div>
    </main>
  );
}
