import { NextResponse, type NextRequest } from "next/server";
import sharp from "sharp";
import { addText } from "@/lib/image/editor";
import { clientIp, rateLimit } from "@/lib/server/rateLimit";

/**
 * GET /api/health/render — renders Arabic text with the bundled fonts and
 * returns a small PNG. Proves that text rendering (Pango + fonts) works in
 * this deployment. No model call, no key needed; rate-limited.
 */
export async function GET(req: NextRequest) {
  const limit = rateLimit(`health:${clientIp(req.headers)}`, 20, 60 * 60 * 1000);
  if (!limit.ok) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  try {
    const base = await sharp({ create: { width: 640, height: 220, channels: 4, background: "#1f4e79" } }).png().toBuffer();
    let img = await addText(base, { text: "زميل يعمل ✓ Zamil OK", font: "cairo", weight: "black", anchor: "top", color: "#ffffff", size: 44 });
    img = await addText(img, { text: "Tajawal تجوال", font: "tajawal", anchor: "center", color: "#ffd54f", size: 32 });
    img = await addText(img, { text: "Amiri أميري", font: "amiri", anchor: "bottom", color: "#e0e0e0", size: 32 });
    return new Response(new Uint8Array(img), { headers: { "Content-Type": "image/png", "Cache-Control": "no-store" } });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : "render failed" }, { status: 500 });
  }
}
