import { NextResponse } from "next/server";

/**
 * POST /api/ai/status — tells the client whether a shared server key exists,
 * so the start screen can ask for a personal key only when one is needed.
 * Reveals nothing about the key itself.
 */
export async function POST() {
  return NextResponse.json({ serverKey: Boolean(process.env.META_API_KEY?.trim()) });
}
