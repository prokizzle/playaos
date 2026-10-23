"use client";

import { useCallback, useEffect, useState } from "react";

import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";

import { useFormStatus } from "react-dom";
import { siApple, siGoogle } from "simple-icons";

import { SimpleIcon } from "@/components/simple-icon";
import { TurnstileWidget } from "@/components/turnstile-widget";
import {
  AUTH_REDIRECT_COOKIE_MAX_AGE,
  AUTH_REDIRECT_COOKIE_NAME,
  getAuthCallbackUrl,
  LOGIN_ERROR_AUTH_EXPIRED,
  LOGIN_ERROR_AUTH_FAILED,
  LOGIN_ERROR_AUTH_RESTART,
  LOGIN_ERROR_PARAM,
  REDIRECT_QUERY_PARAM,
} from "@/lib/contracts/login-redirect";
import { logError, logWarning } from "@/lib/errors/logger";
import type { LoginContent } from "@/lib/storyblok/login";
import { createClient } from "@/lib/supabase/client";

import { signInWithMagicLink } from "./actions";
import { reportTransientNetworkError, TRANSIENT_NETWORK_ERROR_MESSAGE } from "./network-error";
import { signInWithPassword } from "./password-actions";

type EmailMode = "magic-link" | "password";

function SubmitButton({
  label,
  sendingLabel,
  disabled = false,
}: {
  label: string;
  sendingLabel: string;
  disabled?: boolean;
}) {
  const { pending } = useFormStatus();

  return (
    <button
      type="submit"
      className="btn btn-sm border-none bg-primary px-8 text-primary-content hover:bg-primary/90"
      disabled={pending || disabled}
    >
      {pending ? <span className="loading loading-spinner loading-sm" /> : null}
      {pending ? sendingLabel : label}
    </button>
  );
}

interface LoginPageContentProps {
  content: LoginContent;
}

export function LoginPageContent({ content }: LoginPageContentProps) {
  const [error, setError] = useState<string | null>(null);
  const [emailMode, setEmailMode] = useState<EmailMode>("password");
  const [googleLoading, setGoogleLoading] = useState(false);
  const [appleLoading, setAppleLoading] = useState(false);
  const [captchaToken, setCaptchaToken] = useState<string | undefined>(undefined);
  // Bumped to re-key TurnstileWidget after a rejection. Clearing the token
  // isn't enough — the mounted Cloudflare widget keeps its "solved" state and
  // won't mint a fresh one, so the remount is what actually re-arms it.
  const [captchaResetKey, setCaptchaResetKey] = useState(0);
  const router = useRouter();
  const searchParams = useSearchParams();

  // Only gate submission on a captcha when one is actually configured —
  // local dev and previews without NEXT_PUBLIC_TURNSTILE_SITE_KEY render no
  // widget, so requiring a token there would deadlock the form.
  const captchaRequired = Boolean(process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY);

  const resetCaptcha = useCallback(() => {
    setCaptchaToken(undefined);
    setCaptchaResetKey((key) => key + 1);
  }, []);

  // Stable identity: TurnstileWidget's effect depends on onExpire, so an inline
  // arrow would tear down and re-render the widget on every parent render.
  const handleCaptchaExpire = useCallback(() => setCaptchaToken(undefined), []);

  // Clear stale Supabase cookies only after auth callback signals a dead session,
  // so visiting /login while already signed in does not wipe the session.
  useEffect(() => {
    const loginError = searchParams.get(LOGIN_ERROR_PARAM);
    if (
      loginError !== LOGIN_ERROR_AUTH_FAILED &&
      loginError !== LOGIN_ERROR_AUTH_EXPIRED &&
      loginError !== LOGIN_ERROR_AUTH_RESTART
    ) {
      return;
    }

    const errorMessages: Record<string, string> = {
      [LOGIN_ERROR_AUTH_EXPIRED]: "That sign-in link expired or was already used. Request a new code or sign in again.",
      [LOGIN_ERROR_AUTH_RESTART]:
        "It looks like that sign-in link was opened in a different browser or device than the one you started in. Request a new link and open it in the same browser you started from.",
      [LOGIN_ERROR_AUTH_FAILED]: "Sign-in failed. Please try again.",
    };
    setError(errorMessages[loginError] ?? errorMessages[LOGIN_ERROR_AUTH_FAILED]);

    document.cookie.split(";").forEach((c) => {
      const name = c.trim().split("=")[0];
      if (name.startsWith("sb-")) {
        // biome-ignore lint/suspicious/noDocumentCookie: clearing stale auth cookies
        document.cookie = `${name}=; path=/; max-age=0`;
        // biome-ignore lint/suspicious/noDocumentCookie: clearing cross-subdomain auth cookies
        document.cookie = `${name}=; path=/; max-age=0; domain=.wafflecamp.com`;
      }
    });
  }, [searchParams]);

  // Store redirect URL in cookie for cross-app auth (e.g., camp-list -> waffles-admin -> camp-list)
  useEffect(() => {
    const redirectUrl = searchParams.get(REDIRECT_QUERY_PARAM);
    if (redirectUrl) {
      // biome-ignore lint/suspicious/noDocumentCookie: storing cross-app auth redirect URL
      document.cookie = `${AUTH_REDIRECT_COOKIE_NAME}=${encodeURIComponent(redirectUrl)}; path=/; max-age=${AUTH_REDIRECT_COOKIE_MAX_AGE}; SameSite=Lax`;
    }
  }, [searchParams]);

  async function handleGoogleSignIn() {
    try {
      setError(null);
      setGoogleLoading(true);
      const supabase = createClient();
      const origin = process.env.NEXT_PUBLIC_APP_URL ?? window.location.origin;
      const redirectTo = getAuthCallbackUrl(origin);
      logWarning("OAuth redirect debug", {
        action: "googleSignIn",
        extra: { origin, redirectTo },
      });
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo,
        },
      });
      if (error) {
        logError(error, { action: "googleSignIn" });
        setError(error.message);
        setGoogleLoading(false);
      }
    } catch (err) {
      logError(err, { action: "googleSignIn" });
      setError(err instanceof Error ? err.message : "Failed to sign in with Google");
      setGoogleLoading(false);
    }
  }

  async function handleAppleSignIn() {
    try {
      setError(null);
      setAppleLoading(true);
      const supabase = createClient();
      const origin = process.env.NEXT_PUBLIC_APP_URL ?? window.location.origin;
      const redirectTo = getAuthCallbackUrl(origin);
      logWarning("OAuth redirect debug", {
        action: "appleSignIn",
        extra: { origin, redirectTo },
      });
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "apple",
        options: {
          redirectTo,
        },
      });
      if (error) {
        logError(error, { action: "appleSignIn" });
        setError(error.message);
        setAppleLoading(false);
      }
    } catch (err) {
      logError(err, { action: "appleSignIn" });
      setError(err instanceof Error ? err.message : "Failed to sign in with Apple");
      setAppleLoading(false);
    }
  }

  async function handleMagicLink(formData: FormData) {
    try {
      setError(null);
      const result = await signInWithMagicLink(formData);
      if (result?.error) {
        setError(result.error);
        return;
      }
      const email = formData.get("email") as string;
      router.push(`/auth/verify?email=${encodeURIComponent(email)}`);
    } catch (err) {
      if (reportTransientNetworkError(err, "magicLink")) {
        setError(TRANSIENT_NETWORK_ERROR_MESSAGE);
      } else {
        logError(err, { action: "magicLink" });
        setError(err instanceof Error ? err.message : "Failed to send code. Please try again.");
      }
    }
  }

  async function handlePasswordSignIn(formData: FormData) {
    if (captchaToken) {
      formData.set("captchaToken", captchaToken);
    }

    try {
      setError(null);
      const result = await signInWithPassword(formData);
      if (result?.error) {
        setError(result.error);
        // Turnstile tokens are single-use, so any outcome that leaves the user
        // on this form needs a fresh challenge before they can retry.
        resetCaptcha();
      }
      // On success, the server action redirects — no client-side handling needed
    } catch (err) {
      resetCaptcha();
      if (reportTransientNetworkError(err, "passwordSignIn")) {
        setError(TRANSIENT_NETWORK_ERROR_MESSAGE);
      } else {
        logError(err, { action: "passwordSignIn" });
        setError(err instanceof Error ? err.message : "Failed to sign in. Please try again.");
      }
    }
  }

  return (
    <div className="flex min-h-dvh items-center justify-center bg-amber-100 sm:p-4">
      <div className="w-full sm:max-w-md">
        <div className="card min-h-dvh rounded-none bg-base-300/50 sm:min-h-0 sm:rounded-2xl sm:shadow-xl">
          <div className="card-body gap-6">
            {/* Brand header */}
            <div className="flex flex-col items-center gap-3 text-center">
              <Image src="/icon-512.webp" alt="Waffles & House logo" width={64} height={64} className="rounded-xl" />
              <h1 className="font-bold text-2xl tracking-tight">{content.brand_title}</h1>
              <p className="text-base-content/60 text-sm">{content.sign_in_subtitle}</p>
            </div>

            {/* OAuth buttons */}
            <div className="space-y-3">
              <button
                type="button"
                className="btn w-full gap-2 border border-base-300 bg-base-100 shadow-sm hover:bg-base-200"
                onClick={handleGoogleSignIn}
                disabled={googleLoading}
              >
                {googleLoading ? (
                  <span className="loading loading-spinner loading-sm" />
                ) : (
                  <SimpleIcon icon={siGoogle} className="size-4" />
                )}
                {content.google_button_text}
              </button>

              <button
                type="button"
                className="btn w-full gap-2 border border-base-300 bg-base-100 shadow-sm hover:bg-base-200"
                onClick={handleAppleSignIn}
                disabled={appleLoading}
              >
                {appleLoading ? (
                  <span className="loading loading-spinner loading-sm" />
                ) : (
                  <SimpleIcon icon={siApple} className="size-4" />
                )}
                {content.apple_button_text}
              </button>
              {content.apple_note ? (
                <p className="text-center text-base-content/60 text-xs">{content.apple_note}</p>
              ) : null}
            </div>

            <div className="divider text-base-content/60 text-xs uppercase">or</div>

            {/* Email + password sign-in */}
            {emailMode === "password" ? (
              <fieldset className="fieldset">
                <form action={handlePasswordSignIn} className="flex flex-col gap-3">
                  <div>
                    <label htmlFor="password-email" className="fieldset-legend">
                      Email
                    </label>
                    <input
                      id="password-email"
                      name="email"
                      type="email"
                      placeholder="you@example.com"
                      required
                      autoComplete="email"
                      className="input input-bordered w-full"
                    />
                  </div>
                  <div>
                    <label htmlFor="password-input" className="fieldset-legend">
                      Password
                    </label>
                    <input
                      id="password-input"
                      name="password"
                      type="password"
                      placeholder="Password"
                      required
                      autoComplete="current-password"
                      className="input input-bordered w-full"
                    />
                  </div>
                  <TurnstileWidget key={captchaResetKey} onVerify={setCaptchaToken} onExpire={handleCaptchaExpire} />
                  <div className="flex items-center justify-between">
                    <Link href="/auth/forgot-password" className="link link-hover text-xs">
                      {content.forgot_password_link}
                    </Link>
                    <SubmitButton
                      label={content.password_button}
                      sendingLabel={content.password_signing_in}
                      disabled={captchaRequired && !captchaToken}
                    />
                  </div>
                </form>
                <button
                  type="button"
                  className="link link-hover mt-2 text-center text-xs"
                  onClick={() => {
                    setEmailMode("magic-link");
                    setError(null);
                    // Leaving password mode unmounts the widget; drop its token
                    // so coming back requires a freshly solved challenge.
                    resetCaptcha();
                  }}
                >
                  Don&apos;t have a password? Email me a one-time code
                </button>
              </fieldset>
            ) : (
              <fieldset className="fieldset">
                <form action={handleMagicLink} className="flex flex-col gap-2">
                  <div>
                    <label htmlFor="otp-email" className="fieldset-legend">
                      Email
                    </label>
                    <input
                      id="otp-email"
                      name="email"
                      type="email"
                      placeholder="you@example.com"
                      required
                      autoComplete="email"
                      className="input input-bordered w-full"
                    />
                  </div>
                  <SubmitButton label={content.magic_link_button} sendingLabel={content.magic_link_sending} />
                </form>
                <button
                  type="button"
                  className="link link-hover mt-2 text-center text-xs"
                  onClick={() => {
                    setEmailMode("password");
                    setError(null);
                    resetCaptcha();
                  }}
                >
                  Sign in with password instead
                </button>
              </fieldset>
            )}

            {error && (
              <div role="alert" className="alert alert-error">
                <svg
                  aria-hidden="true"
                  xmlns="http://www.w3.org/2000/svg"
                  className="size-6 shrink-0 stroke-current"
                  fill="none"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="2"
                    d="M10 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2m7-2a9 9 0 11-18 0 9 9 0 0118 0z"
                  />
                </svg>
                <span>{error}</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
