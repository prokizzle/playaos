import { type NextRequest, NextResponse } from "next/server";

import { verifyWebhook } from "@clerk/nextjs/webhooks";
import { and, eq, isNull } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import { profiles } from "@/lib/drizzle/schema/schema";
import { logInfo } from "@/lib/errors/logger";

export async function POST(req: NextRequest) {
  let evt: Awaited<ReturnType<typeof verifyWebhook>>;

  // Support both the legacy CLERK_WEBHOOK_SECRET name and the canonical CLERK_WEBHOOK_SIGNING_SECRET
  const signingSecret = process.env.CLERK_WEBHOOK_SIGNING_SECRET ?? process.env.CLERK_WEBHOOK_SECRET;
  if (!signingSecret) {
    return NextResponse.json({ error: "Webhook secret not configured" }, { status: 500 });
  }

  try {
    evt = await verifyWebhook(req, { signingSecret });
  } catch {
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  }

  switch (evt.type) {
    case "user.created": {
      const { id, email_addresses, primary_email_address_id } = evt.data;
      const email = email_addresses.find((ea) => ea.id === primary_email_address_id)?.email_address;
      if (!email) break;

      // Link any pre-existing unlinked profiles (e.g. admin-imported members) to this Clerk user.
      // Only updates profiles with no clerkUserId set, and at most one per org to respect
      // the composite unique index on (clerk_user_id, org_id).
      // Profile auto-creation for new SSO users is handled lazily in requirePortalAuth()
      // which has the org context needed to scope the insert correctly.
      const unlinked = await db.query.profiles.findMany({
        where: and(eq(profiles.email, email), isNull(profiles.clerkUserId)),
      });
      if (unlinked.length > 0) {
        const seenOrgIds = new Set<string>();
        for (const p of unlinked) {
          if (seenOrgIds.has(p.orgId)) continue;
          seenOrgIds.add(p.orgId);
          await db
            .update(profiles)
            .set({ clerkUserId: id })
            .where(and(eq(profiles.id, p.id), isNull(profiles.clerkUserId)));
        }
        logInfo("Linked existing profiles to Clerk user", {
          action: "clerk.webhook",
          extra: { count: seenOrgIds.size },
        });
      }
      break;
    }

    case "user.updated": {
      const { id, email_addresses, primary_email_address_id } = evt.data;
      const email = email_addresses.find((ea) => ea.id === primary_email_address_id)?.email_address;
      if (!email) break;

      // Sync primary email address if it changed
      await db.update(profiles).set({ email }).where(eq(profiles.clerkUserId, id));
      logInfo("Synced email for Clerk user", { action: "clerk.webhook" });
      break;
    }

    case "user.deleted": {
      const { id } = evt.data;
      if (!id) break;
      await db.update(profiles).set({ status: "deactivated" }).where(eq(profiles.clerkUserId, id));
      logInfo("Deactivated profile for deleted Clerk user", { action: "clerk.webhook" });
      break;
    }

    default:
      logInfo("Unhandled Clerk webhook event", { action: "clerk.webhook", extra: { type: evt.type } });
  }

  return NextResponse.json({ received: true });
}
