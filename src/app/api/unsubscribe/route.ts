import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";

import { logError } from "@playa-os/portal-infra/errors/logger";
import { eq } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import { profiles } from "@/lib/drizzle/schema/schema";
import { verifyUnsubscribeToken } from "@/lib/email/unsubscribe";

export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("token");

  if (!token) {
    redirect("/unsubscribed?error=missing_token");
  }

  const userId = await verifyUnsubscribeToken(token);

  if (!userId) {
    redirect("/unsubscribed?error=invalid_token");
  }

  try {
    await db
      .update(profiles)
      .set({
        emailMarketingOptIn: false,
        marketingOptOutAt: new Date().toISOString(),
      })
      .where(eq(profiles.id, userId));
  } catch (error) {
    logError(error, { action: "unsubscribe" });
    redirect("/unsubscribed?error=update_failed");
  }

  redirect("/unsubscribed?success=true");
}
