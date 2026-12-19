import type { Metadata } from "next";
import { AdminView } from "@/components/AdminView";

export const metadata: Metadata = { title: "Admin — Zamil", robots: { index: false, follow: false } };

/** Owner dashboard. The page is a shell; the numbers come from /api/admin/stats, which checks the Pi username. */
export default function AdminPage() {
  return <AdminView />;
}
