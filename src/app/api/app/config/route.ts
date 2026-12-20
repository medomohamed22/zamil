import { NextResponse } from "next/server";

/**
 * GET /api/app/config — public settings for the Android app: the Pi Sign-in
 * client id (public, same as the website's), and the oldest app version that
 * still works (older apps ask to update).
 */
export function GET() {
  return NextResponse.json(
    {
      piClientId: process.env.NEXT_PUBLIC_PI_CLIENT_ID ?? null,
      minVersion: process.env.ZAMIL_APP_MIN_VERSION ?? "1.0.0",
      latestVersion: process.env.ZAMIL_APP_LATEST_VERSION ?? "1.0.0",
      downloadUrl: "https://zamil-two.vercel.app/app",
    },
    { headers: { "Cache-Control": "public, max-age=300" } },
  );
}
