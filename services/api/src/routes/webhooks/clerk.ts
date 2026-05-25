import { and, eq, inArray, isNull } from "drizzle-orm";
import { Hono } from "hono";
import { Webhook } from "svix";

import { profiles } from "../../../../../packages/db/src/schema/schema.js";
import { db } from "../../lib/db.js";

const clerkWebhook = new Hono();

interface ClerkEmailAddress {
  id: string;
  email_address: string;
}

interface ClerkWebhookEvent {
  type: string;
  data: {
    id?: string | null;
    email_addresses?: ClerkEmailAddress[];
    primary_email_address_id?: string | null;
  };
}

clerkWebhook.post("/", async (c) => {
  const signingSecret = process.env.CLERK_WEBHOOK_SIGNING_SECRET ?? process.env.CLERK_WEBHOOK_SECRET;

  if (!signingSecret) {
    return c.json({ error: "Webhook secret not configured" }, 500);
  }

  const body = await c.req.text();
  const svixId = c.req.header("svix-id");
  const svixTimestamp = c.req.header("svix-timestamp");
  const svixSignature = c.req.header("svix-signature");

  if (!svixId || !svixTimestamp || !svixSignature) {
    return c.json({ error: "Missing svix headers" }, 400);
  }

  let evt: ClerkWebhookEvent;
  try {
    const wh = new Webhook(signingSecret);
    evt = wh.verify(body, {
      "svix-id": svixId,
      "svix-timestamp": svixTimestamp,
      "svix-signature": svixSignature,
    }) as ClerkWebhookEvent;
  } catch {
    return c.json({ error: "Invalid signature" }, 400);
  }

  switch (evt.type) {
    case "user.created": {
      const { id, email_addresses, primary_email_address_id } = evt.data;
      const email = email_addresses?.find((ea) => ea.id === primary_email_address_id)?.email_address;
      if (!id || !email) break;

      // Intentional cross-org query: this is a system-level webhook handler that must
      // link Clerk users to pre-existing profiles across all orgs (e.g. admin-imported
      // members). The orgId filter is intentionally omitted here.
      const [unlinked, alreadyLinked] = await Promise.all([
        db
          .select({ id: profiles.id, orgId: profiles.orgId })
          .from(profiles)
          .where(and(eq(profiles.email, email), isNull(profiles.clerkUserId))),
        // Guard: exclude orgs that already have a profile linked to this Clerk user
        // to avoid unique-index conflicts on (clerk_user_id, org_id).
        db.select({ orgId: profiles.orgId }).from(profiles).where(eq(profiles.clerkUserId, id)),
      ]);

      if (unlinked.length > 0) {
        const blockedOrgIds = new Set(alreadyLinked.map((p) => p.orgId));
        const seenOrgIds = new Set<string>();
        const targetIds: string[] = [];

        for (const p of unlinked) {
          if (blockedOrgIds.has(p.orgId)) continue;
          if (seenOrgIds.has(p.orgId)) continue;
          seenOrgIds.add(p.orgId);
          targetIds.push(p.id);
        }

        if (targetIds.length > 0) {
          await db.transaction(async (tx) => {
            await tx
              .update(profiles)
              .set({ clerkUserId: id })
              .where(and(inArray(profiles.id, targetIds), isNull(profiles.clerkUserId)));
          });

          // biome-ignore lint/suspicious/noConsole: intentional structured logging in API service
          console.info(`[clerk.webhook] Linked ${seenOrgIds.size} existing profile(s) to Clerk user`);
        }
      }
      break;
    }

    case "user.updated": {
      const { id, email_addresses, primary_email_address_id } = evt.data;
      const email = email_addresses?.find((ea) => ea.id === primary_email_address_id)?.email_address;
      if (!id || !email) break;

      // Intentional cross-org update: syncs the primary email across all orgs for this Clerk user.
      await db.update(profiles).set({ email }).where(eq(profiles.clerkUserId, id));
      // biome-ignore lint/suspicious/noConsole: intentional structured logging in API service
      console.info("[clerk.webhook] Synced email for Clerk user");
      break;
    }

    case "user.deleted": {
      const { id } = evt.data;
      if (!id) break;
      // Intentional cross-org update: marks all profiles for this Clerk user as inactive.
      // Uses "inactive" per the profiles_status_check DB constraint.
      await db.update(profiles).set({ status: "inactive" }).where(eq(profiles.clerkUserId, id));
      // biome-ignore lint/suspicious/noConsole: intentional structured logging in API service
      console.info("[clerk.webhook] Deactivated profile for deleted Clerk user");
      break;
    }

    default:
      // biome-ignore lint/suspicious/noConsole: intentional structured logging in API service
      console.info(`[clerk.webhook] Unhandled event type: ${evt.type}`);
  }

  return c.json({ received: true });
});

export { clerkWebhook };
