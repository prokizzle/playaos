"use server";

import { EVENTS, track } from "@/lib/analytics";
import { isCaptchaError, isEmailDeliveryError, isRateLimitError } from "@/lib/auth/supabase-auth-errors";
import { getAuthCallbackUrl } from "@/lib/contracts/login-redirect";
import { logError, logWarning } from "@/lib/errors/logger";
import { createClient } from "@/lib/supabase/server";

interface MagicLinkSignInResult {
  error?: string;
  success?: boolean;
}

function getAuthErrorDetail(error: unknown) {
  if (!error || typeof error !== "object") {
    return { code: undefined, message: undefined };
  }

  const authError = error as { code?: unknown; message?: unknown };

  return {
    code: typeof authError.code === "string" ? authError.code : undefined,
    message: typeof authError.message === "string" ? authError.message : undefined,
  };
}

function handleExpectedMagicLinkError(error: unknown): MagicLinkSignInResult | null {
  const detail = getAuthErrorDetail(error);

  if (isRateLimitError(error)) {
    logWarning(detail.message ?? "magic link rate limited", {
      action: "signInWithMagicLink",
      extra: { code: detail.code },
    });
    return { error: "Please wait a moment before requesting another sign-in link." };
  }
  if (isCaptchaError(error)) {
    logWarning(detail.message ?? "magic link captcha failed", {
      action: "signInWithMagicLink",
      extra: { code: detail.code },
    });
    return { error: "CAPTCHA verification failed. Please try again." };
  }
  if (isEmailDeliveryError(error)) {
    logWarning(detail.message ?? "magic link email undeliverable", {
      action: "signInWithMagicLink",
      extra: { code: detail.code },
    });
    return { error: "We couldn't deliver to that email address. Please check it and try again." };
  }

  return null;
}

export async function signInWithMagicLink(formData: FormData): Promise<MagicLinkSignInResult> {
  const email = formData.get("email") as string;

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
      const expectedError = handleExpectedMagicLinkError(error);
      if (expectedError) return expectedError;

      logError(error, { action: "signInWithMagicLink", extra: { email } });
      return { error: error.message };
    }

    track("anonymous", EVENTS.MAGIC_LINK_REQUESTED, { email });
    return { success: true };
  } catch (err) {
    const expectedError = handleExpectedMagicLinkError(err);
    if (expectedError) return expectedError;

    logError(err, { action: "signInWithMagicLink", extra: { email } });
    return { error: err instanceof Error ? err.message : "An unexpected error occurred" };
  }
}
