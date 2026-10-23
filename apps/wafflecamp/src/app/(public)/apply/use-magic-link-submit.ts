"use client";

import { useCallback, useEffect, useState } from "react";

import { logError } from "@/lib/errors/logger";

import type { SendMagicLinkResult } from "./actions";

const RETRY_COOLDOWN_SECONDS = 15;
const RATE_LIMIT_ERROR_MESSAGE = `Please wait ${RETRY_COOLDOWN_SECONDS} seconds before requesting another sign-in link.`;

interface SubmitInput {
  email: string;
  firstName: string;
  lastName: string;
  marketingOptIn: boolean;
}

/**
 * Action prop shape — matches the project's Component-Action pattern (CLAUDE.md):
 * components receive actions as props instead of importing server actions
 * directly, so tests can swap in `vi.fn()` without module mocking.
 */
export interface MagicLinkActions {
  sendMagicLink: (
    email: string,
    marketingOptIn?: boolean,
    firstName?: string,
    lastName?: string,
    captchaToken?: string,
  ) => Promise<SendMagicLinkResult>;
}

interface UseMagicLinkSubmitResult {
  /** True after a magic link has been successfully sent. */
  sent: boolean;
  /** Action error message (already user-friendly), null on success / not-yet-submitted. */
  error: string | null;
  /** In-flight indicator. */
  isLoading: boolean;
  /** Captcha token from Turnstile, or undefined when captcha isn't configured. */
  captchaToken: string | undefined;
  /** Stable React.SetStateAction for Turnstile's onVerify. */
  setCaptchaToken: (token: string | undefined) => void;
  /** Stable callback for Turnstile's onExpire — clears the token without re-render churn. */
  clearCaptchaToken: () => void;
  /** Pass as `key` on TurnstileWidget so a server-side captcha rejection forces a fresh challenge. */
  captchaResetKey: number;
  /** Seconds remaining before the user can request another magic link. 0 = ready. */
  secondsUntilRetry: number;
  /**
   * True when the form must wait for a Turnstile token before submit.
   * Only true when NEXT_PUBLIC_TURNSTILE_SITE_KEY is set; dev/local renders no widget.
   */
  captchaRequired: boolean;
  /** Submit the magic link request. Updates `sent` / `error` / cooldown. */
  submit: (input: SubmitInput) => Promise<void>;
  /**
   * Reset the form so the user can request another link. No-op while a
   * cooldown is active — caller should also gate the UI on `secondsUntilRetry`.
   */
  reset: () => void;
}

/**
 * Shared state machine for the apply-flow magic link forms (signup-email-form
 * + email-gate). Captures three behaviors that previously lived inline in both:
 *   - Captcha token plumbing (Turnstile, no-op when env unset)
 *   - 15s retry cooldown driven by retryable errors (`rate_limited` and `email_undeliverable`)
 *     and by the user's "Try again" click
 *   - Distinct error rendering for rate-limit vs generic failures
 */
export function useMagicLinkSubmit(actions: MagicLinkActions): UseMagicLinkSubmitResult {
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [captchaToken, setCaptchaToken] = useState<string | undefined>(undefined);
  const [cooldownEndsAt, setCooldownEndsAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  // Bumped whenever a captcha rejection invalidates the token. Consumers
  // pass this as a React `key` to TurnstileWidget so the underlying
  // Cloudflare widget unmounts and re-mounts with a fresh challenge —
  // simply clearing captchaToken isn't enough because the rendered
  // widget keeps its "solved" state.
  const [captchaResetKey, setCaptchaResetKey] = useState(0);

  // Tick once a second only while a cooldown is in the future. When the
  // cooldown lapses we null out cooldownEndsAt, which causes this effect's
  // cleanup to run and the interval to stop — no perpetual setInterval.
  // We also refresh `now` synchronously when the effect arms so the first
  // render after starting the cooldown doesn't show a stale (inflated)
  // countdown derived from the mount-time `now`.
  useEffect(() => {
    if (cooldownEndsAt === null || cooldownEndsAt <= Date.now()) {
      if (cooldownEndsAt !== null) setCooldownEndsAt(null);
      return;
    }
    setNow(Date.now());
    const interval = setInterval(() => {
      const next = Date.now();
      setNow(next);
      if (cooldownEndsAt <= next) setCooldownEndsAt(null);
    }, 1000);
    return () => clearInterval(interval);
  }, [cooldownEndsAt]);

  const secondsUntilRetry = cooldownEndsAt === null ? 0 : Math.max(0, Math.ceil((cooldownEndsAt - now) / 1000));
  const captchaRequired = Boolean(process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY);
  const startCooldown = useCallback(() => {
    const startedAt = Date.now();
    setNow(startedAt);
    setCooldownEndsAt(startedAt + RETRY_COOLDOWN_SECONDS * 1000);
  }, []);

  const submit = useCallback(
    async ({ email, firstName, lastName, marketingOptIn }: SubmitInput) => {
      setIsLoading(true);
      setError(null);

      try {
        const result: SendMagicLinkResult = await actions.sendMagicLink(
          email,
          marketingOptIn,
          firstName,
          lastName,
          captchaToken,
        );

        if (result.error) {
          setError(result.error);
          // Rate-limit hits get a fresh cooldown so the user can't retry
          // immediately and re-trigger the same 429.
          if (result.errorCode === "rate_limited") {
            setError(RATE_LIMIT_ERROR_MESSAGE);
            startCooldown();
          }
          // SMTP rejection (invalid/bouncing address) — also start a cooldown
          // so the user can't hammer Supabase's SMTP with the same bad address,
          // generating WAFFLES-ADMIN-62 / WAFFLES-ADMIN-5K in Sentry.
          if (result.errorCode === "email_undeliverable") {
            startCooldown();
          }
          // Captcha failure invalidates the existing token; user must solve again.
          // Special case: server requires captcha but the client has no Turnstile
          // env (NEXT_PUBLIC_TURNSTILE_SITE_KEY) — the widget is a no-op so there's
          // no way for the user to satisfy the gate. Override with a config-error
          // message so the form doesn't silently deadlock with "please solve" text
          // when there's nothing to solve.
          if (result.errorCode === "captcha_required") {
            setCaptchaToken(undefined);
            // Force a fresh widget render — the Cloudflare iframe doesn't
            // re-prompt on token rejection without a remount.
            setCaptchaResetKey((k) => k + 1);
            if (!process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY) {
              setError(
                "CAPTCHA verification is required, but it isn't configured in this environment. Please contact support.",
              );
            }
          }
          return;
        }

        setSent(true);
        // Start a cooldown matching the per-IP sign_in_sign_ups rate
        // (30/5min ≈ 1 every 10s) with a small safety margin.
        // Supabase's [auth.email].max_frequency is 1s — this is a
        // coarser UX guard to prevent double-clicks and match the
        // per-IP throttle.
        startCooldown();
      } catch (err) {
        // The action handles its own errors and returns { error }, but we
        // defend against truly unexpected throws (network failure mid-action,
        // server crash) so the form doesn't get stuck in `isLoading=true`.
        // Surface it to the error tracker so we can diagnose the underlying
        // issue rather than just showing the user a generic message.
        logError(err, { action: "useMagicLinkSubmit.submit" });
        setError("Something went wrong sending your magic link. Please try again.");
      } finally {
        setIsLoading(false);
      }
    },
    [captchaToken, actions, startCooldown],
  );

  const reset = useCallback(() => {
    if (cooldownEndsAt !== null && cooldownEndsAt > Date.now()) return;
    setSent(false);
    setError(null);
    setCaptchaToken(undefined);
    // Defensive: even though the interval already nulls cooldownEndsAt when
    // it lapses, reset can be called between ticks. Keep state internally
    // consistent so a follow-up render doesn't think we're cooling down.
    setCooldownEndsAt(null);
  }, [cooldownEndsAt]);

  // Stable reference so passing this as <TurnstileWidget onExpire={...}>
  // doesn't churn the widget on every parent re-render.
  const clearCaptchaToken = useCallback(() => setCaptchaToken(undefined), []);

  return {
    sent,
    error,
    isLoading,
    captchaToken,
    setCaptchaToken,
    clearCaptchaToken,
    captchaResetKey,
    secondsUntilRetry,
    captchaRequired,
    submit,
    reset,
  };
}
