import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";

import { verifyUnsubscribeToken } from "@/lib/email/unsubscribe";
import { logError, logWarning } from "@/lib/errors/logger";
import { globalBackend } from "@/lib/playaos/flag";
import { createServiceClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  // A person clicks this link from an email, so under PlayaOS (no unsubscribe
  // endpoint yet, cutover decision D6) send them to a human page that says how to
  // opt out, never raw JSON, and never write the legacy profile.
  if (globalBackend() === "playaos") {
    logWarning("Unsubscribe link used while PlayaOS backend is active", {
      action: "unsubscribe",
      extra: { event: "legacy_endpoint_gone", reason: "backend=playaos" },
    });
    redirect("/unsubscribed?error=moved");
  }

  const token = request.nextUrl.searchParams.get("token");

  if (!token) {
    redirect("/unsubscribed?error=missing_token");
  }

  const userId = await verifyUnsubscribeToken(token);

  if (!userId) {
    redirect("/unsubscribed?error=invalid_token");
  }

  const supabase = createServiceClient();

  const { error } = await supabase
    .from("profiles")
    .update({
      email_marketing_opt_in: false,
      marketing_opt_out_at: new Date().toISOString(),
    })
    .eq("id", userId);

  if (error) {
    logError(error, { action: "unsubscribe" });
    redirect("/unsubscribed?error=update_failed");
  }

  redirect("/unsubscribed?success=true");
}
