import { type NextRequest, NextResponse } from "next/server";

import { invalidate } from "@/lib/cache";
import { logInfo } from "@/lib/errors/logger";

/**
 * Storyblok webhook handler for on-demand revalidation.
 *
 * Configure in Storyblok → Settings → Webhooks:
 *   URL: https://app.wafflecamp.com/api/webhooks/storyblok?secret=<STORYBLOK_WEBHOOK_SECRET>
 *   Events: Story published, Story unpublished, Story deleted
 *
 * Revalidates all pages that consume Storyblok content.
 */
export async function POST(request: NextRequest) {
  const secret = request.nextUrl.searchParams.get("secret");
  const expectedSecret = process.env.STORYBLOK_WEBHOOK_SECRET;

  if (!expectedSecret || secret !== expectedSecret) {
    return NextResponse.json({ error: "Invalid secret" }, { status: 401 });
  }

  invalidate.storyblokContent();

  logInfo("Storyblok webhook: revalidated Storyblok pages", { action: "storyblok.webhook" });

  return NextResponse.json({ revalidated: true });
}
