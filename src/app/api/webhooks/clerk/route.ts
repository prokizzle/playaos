import { headers } from "next/headers";
import { NextResponse } from "next/server";

import { eq } from "drizzle-orm";
import { Webhook } from "svix";

import { db } from "@/lib/drizzle";
import { profiles } from "@/lib/drizzle/schema/schema";
import { logInfo } from "@/lib/errors/logger";

export async function POST(request: Request) {
  const WEBHOOK_SECRET = process.env.CLERK_WEBHOOK_SECRET;
  if (!WEBHOOK_SECRET) {
    return NextResponse.json({ error: "Webhook secret not configured" }, { status: 500 });
  }

  const headerPayload = await headers();
  const svixId = headerPayload.get("svix-id");
  const svixTimestamp = headerPayload.get("svix-timestamp");
  const svixSignature = headerPayload.get("svix-signature");

  if (!svixId || !svixTimestamp || !svixSignature) {
    return NextResponse.json({ error: "Missing svix headers" }, { status: 400 });
  }

  const payload = await request.json();
  const body = JSON.stringify(payload);

  const wh = new Webhook(WEBHOOK_SECRET);
  let event: { type: string; data: Record<string, unknown> };

  try {
    event = wh.verify(body, {
      "svix-id": svixId,
      "svix-timestamp": svixTimestamp,
      "svix-signature": svixSignature,
    }) as typeof event;
  } catch {
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  }

  switch (event.type) {
    case "user.created": {
      const { id, email_addresses } = event.data as {
        id: string;
        email_addresses: { email_address: string }[];
      };
      const email = email_addresses[0]?.email_address;

      // Check if profile exists with this email (pre-existing member)
      const existing = email ? await db.query.profiles.findFirst({ where: eq(profiles.email, email) }) : null;

      if (existing) {
        await db.update(profiles).set({ clerkUserId: id }).where(eq(profiles.id, existing.id));
        logInfo("Linked existing profile to Clerk user", {
          action: "clerk.webhook",
          extra: { profileId: existing.id },
        });
      }
      break;
    }

    case "user.deleted": {
      const { id } = event.data as { id: string };
      await db.update(profiles).set({ status: "deactivated" }).where(eq(profiles.clerkUserId, id));
      logInfo("Deactivated profile for deleted Clerk user", { action: "clerk.webhook" });
      break;
    }
  }

  return NextResponse.json({ received: true });
}
