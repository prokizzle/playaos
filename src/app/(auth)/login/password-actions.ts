"use server";

import { redirect } from "next/navigation";

import { getCampBranding } from "@/config/camp";
import { EVENTS, track } from "@/lib/analytics";
import { resolvePostAuthRedirect } from "@/lib/auth/post-auth";
import { getAuthCallbackUrl } from "@/lib/contracts/login-redirect";
import { logError } from "@/lib/errors/logger";
import { createClient } from "@/lib/supabase/server";

export async function signInWithPassword(formData: FormData) {
  const email = formData.get("email")?.toString() ?? "";
  const password = formData.get("password")?.toString() ?? "";

  if (!email || !password) {
    return { error: "Email and password are required" };
  }

  let redirectPath: string;

  try {
    const supabase = await createClient();

    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (error) {
      logError(error, { action: "signInWithPassword", extra: { email } });
      return { error: "Invalid email or password. Please try again." };
    }

    if (!data.user) {
      return { error: "Sign in failed. Please try again." };
    }

    track(data.user.id, EVENTS.PASSWORD_SIGN_IN, { email });

    redirectPath = await resolvePostAuthRedirect(supabase, data.user.id);
  } catch (err) {
    logError(err, { action: "signInWithPassword", extra: { email } });
    return { error: err instanceof Error ? err.message : "An unexpected error occurred" };
  }

  redirect(redirectPath);
}

export async function forgotPassword(formData: FormData) {
  const email = formData.get("email")?.toString() ?? "";

  if (!email) {
    return { error: "Email is required" };
  }

  try {
    const supabase = await createClient();
    const origin = getCampBranding().appUrl;
    const redirectTo = getAuthCallbackUrl(origin);

    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo,
    });

    if (error) {
      logError(error, { action: "forgotPassword", extra: { email } });
      // Don't reveal whether the email exists — always show success
    }

    track("anonymous", EVENTS.PASSWORD_RESET_REQUESTED, { email });
    return { success: true };
  } catch (err) {
    logError(err, { action: "forgotPassword", extra: { email } });
    return { error: err instanceof Error ? err.message : "An unexpected error occurred" };
  }
}
