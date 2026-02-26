import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";

import { verifyUnsubscribeToken } from "@/lib/email/unsubscribe";
import { logError } from "@/lib/errors/logger";
import { createServiceClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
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
