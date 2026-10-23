"use server";

import { redirect } from "next/navigation";

import { EVENTS, track } from "@/lib/analytics";
import { resolvePostAuthRedirect } from "@/lib/auth/post-auth";
import {
  authErrorMessage,
  isCaptchaError,
  isEmailDeliveryError,
  isInvalidCredentialsError,
  isRateLimitError,
} from "@/lib/auth/supabase-auth-errors";
import { getAuthCallbackUrl } from "@/lib/contracts/login-redirect";
import { logError, logWarning } from "@/lib/errors/logger";
import { createClient } from "@/lib/supabase/server";

const INVALID_CREDENTIALS_MESSAGE = "Invalid email or password. Please try again.";

export interface PasswordSignInResult {
  error?: string;
}

/**
 * Map the sign-in failures we expect in production onto warnings.
 *
 * `/login` takes sustained credential-stuffing traffic from rotating Tor
 * exits (WAFFLES-ADMIN-4G). A wrong password is the expected outcome there
 * and for ordinary typos alike, so it must not page Sentry. Returns null for
 * anything unrecognised, which the caller escalates to `logError`.
 */
function handleExpectedPasswordError(error: unknown): PasswordSignInResult | null {
  if (isInvalidCredentialsError(error)) {
    // No email in the payload: it is attacker-controlled here, and belongs to
    // a real member on a genuine typo. Neither should land in Sentry.
    logWarning("password sign-in rejected: invalid credentials", { action: "signInWithPassword" });
    return { error: INVALID_CREDENTIALS_MESSAGE };
  }
  if (isCaptchaError(error)) {
    logWarning("password sign-in captcha failed", { action: "signInWithPassword" });
    return { error: "CAPTCHA verification failed. Please try again." };
  }
  if (isRateLimitError(error)) {
    logWarning("password sign-in rate limited", { action: "signInWithPassword" });
    return { error: "Too many attempts. Please wait a moment and try again." };
  }
  return null;
}

export async function signInWithPassword(formData: FormData): Promise<PasswordSignInResult | undefined> {
  const email = formData.get("email")?.toString() ?? "";
  const password = formData.get("password")?.toString() ?? "";
  const captchaToken = formData.get("captchaToken")?.toString() || undefined;

  if (!email || !password) {
    return { error: "Email and password are required" };
  }

  let redirectPath: string;

  try {
    const supabase = await createClient();

    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
      options: { captchaToken },
    });

    if (error) {
      const expectedError = handleExpectedPasswordError(error);
      if (expectedError) return expectedError;

      logError(error, { action: "signInWithPassword" });
      return { error: INVALID_CREDENTIALS_MESSAGE };
    }

    if (!data.user) {
      return { error: "Sign in failed. Please try again." };
    }

    track(data.user.id, EVENTS.PASSWORD_SIGN_IN, { email });

    redirectPath = await resolvePostAuthRedirect(supabase, data.user.id);
  } catch (err) {
    const expectedError = handleExpectedPasswordError(err);
    if (expectedError) return expectedError;

    logError(err, { action: "signInWithPassword" });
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
    const origin = process.env.NEXT_PUBLIC_APP_URL || "https://wafflecamp.com";
    const redirectTo = getAuthCallbackUrl(origin);

    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo,
    });

    if (error) {
      // Two expected conditions here, neither a fault:
      //  - SMTP rejected the recipient (mistyped / bouncing address);
      //  - Supabase throttles recovery emails per address, so a member tapping
      //    "resend" is rate-limited and just needs to wait (WAFFLES-ADMIN-62).
      // Both log as warnings; anything else is a real failure.
      if (isEmailDeliveryError(error) || isRateLimitError(error)) {
        logWarning(authErrorMessage(error, "recovery email not sent"), { action: "forgotPassword" });
      } else {
        logError(error, { action: "forgotPassword" });
      }
      // Don't reveal whether the email exists — always show success
    }

    track("anonymous", EVENTS.PASSWORD_RESET_REQUESTED, { email });
    return { success: true };
  } catch (err) {
    logError(err, { action: "forgotPassword" });
    return { error: err instanceof Error ? err.message : "An unexpected error occurred" };
  }
}
