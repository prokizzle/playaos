"use server";

import { resolvePostAuthRedirect } from "@/lib/auth/post-auth";
import { getAuthCallbackUrl } from "@/lib/contracts/login-redirect";
import { logError } from "@/lib/errors/logger";
import { createClient } from "@/lib/supabase/server";

export async function verifyLoginOtp(email: string, token: string) {
  if (!email || !token) {
    return { error: "Email and verification code are required" };
  }

  try {
    const supabase = await createClient();

    const { error } = await supabase.auth.verifyOtp({
      email,
      token,
      type: "email",
    });

    if (error) {
      logError(error, { action: "verifyLoginOtp", extra: { email } });
      return { error: error.message };
    }

    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return { error: "Verification failed. Please try again." };
    }

    const redirectTo = await resolvePostAuthRedirect(supabase, user.id);
    return { redirectTo };
  } catch (err) {
    logError(err, { action: "verifyLoginOtp", extra: { email } });
    return { error: err instanceof Error ? err.message : "An unexpected error occurred" };
  }
}

export async function resendOtp(email: string) {
  if (!email) {
    return { error: "Email is required" };
  }

  try {
    const supabase = await createClient();
    const origin = process.env.NEXT_PUBLIC_APP_URL || "https://wafflecamp.com";
    const emailRedirectTo = getAuthCallbackUrl(origin);

    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: {
        emailRedirectTo,
        shouldCreateUser: false,
      },
    });

    if (error) {
      logError(error, { action: "resendOtp", extra: { email } });
      return { error: error.message };
    }

    return { success: true };
  } catch (err) {
    logError(err, { action: "resendOtp", extra: { email } });
    return { error: err instanceof Error ? err.message : "An unexpected error occurred" };
  }
}
