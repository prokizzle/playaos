"use server";

import { getCampBranding } from "@/config/camp";
import { EVENTS, track } from "@/lib/analytics";
import { getAuthCallbackUrl } from "@/lib/contracts/login-redirect";
import { logError } from "@/lib/errors/logger";
import { createClient } from "@/lib/supabase/server";

export async function signInWithMagicLink(formData: FormData) {
  const email = formData.get("email") as string;

  if (!email) {
    return { error: "Email is required" };
  }

  try {
    const supabase = await createClient();
    const origin = getCampBranding().appUrl;
    const emailRedirectTo = getAuthCallbackUrl(origin);

    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: {
        emailRedirectTo,
      },
    });

    if (error) {
      logError(error, { action: "signInWithMagicLink", extra: { email } });
      return { error: error.message };
    }

    track("anonymous", EVENTS.MAGIC_LINK_REQUESTED, { email });
    return { success: true };
  } catch (err) {
    logError(err, { action: "signInWithMagicLink", extra: { email } });
    return { error: err instanceof Error ? err.message : "An unexpected error occurred" };
  }
}
