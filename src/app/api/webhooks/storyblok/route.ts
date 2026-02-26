import { type NextRequest, NextResponse } from "next/server";

import { invalidate } from "@/lib/cache";
import { logInfo } from "@/lib/errors/logger";

/**
 * @deprecated Use /api/webhooks/sanity instead. Kept for backwards compatibility during migration.
 * Revalidates Sanity-backed pages when called (e.g. from old Storyblok webhook URL).
 */
export async function POST(request: NextRequest) {
  const secret = request.nextUrl.searchParams.get("secret");
  const expectedSecret = process.env.STORYBLOK_WEBHOOK_SECRET ?? process.env.SANITY_WEBHOOK_SECRET;

  if (!expectedSecret || secret !== expectedSecret) {
    return NextResponse.json({ error: "Invalid secret" }, { status: 401 });
  }

  invalidate.sanityContent();

  logInfo("Legacy webhook: revalidated Sanity pages", { action: "webhook.legacy" });

  return NextResponse.json({ revalidated: true });
}
