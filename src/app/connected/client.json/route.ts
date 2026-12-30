import { NextResponse } from "next/server";
import { isBeta, siteHost } from "@/lib/edition";
import { CLIENT_DOCUMENT, clientMetadata } from "@/lib/server/sites";

/** Who Zamil is, for sites it connects to (OAuth Client ID Metadata Document): this address is our client id. */
export function GET() {
  if (!isBeta()) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return NextResponse.json({ client_id: `https://${siteHost()}${CLIENT_DOCUMENT}`, ...clientMetadata() }, { headers: { "Cache-Control": "public, max-age=3600", "Access-Control-Allow-Origin": "*" } });
}
