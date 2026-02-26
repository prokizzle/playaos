import { type NextRequest, NextResponse } from "next/server";

import { invalidate } from "@/lib/cache";
import { logInfo } from "@/lib/errors/logger";

/**
 * Sanity webhook handler for on-demand revalidation.
 *
 * Configure in Sanity Studio → API → Webhooks:
 *   URL: https://your-app.com/api/webhooks/sanity?secret=<SANITY_WEBHOOK_SECRET>
 *   Trigger on: Create, Update, Delete
 *
 * Revalidates all pages that consume Sanity content.
 */
export async function POST(request: NextRequest) {
  const secret = request.nextUrl.searchParams.get("secret");
  const expectedSecret = process.env.SANITY_WEBHOOK_SECRET;

  if (!expectedSecret || secret !== expectedSecret) {
    return NextResponse.json({ error: "Invalid secret" }, { status: 401 });
  }

  invalidate.sanityContent();

  logInfo("Sanity webhook: revalidated Sanity pages", { action: "sanity.webhook" });

  return NextResponse.json({ revalidated: true });
}
