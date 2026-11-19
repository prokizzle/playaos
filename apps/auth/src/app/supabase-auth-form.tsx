"use client";

import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { Button } from "@playaos/ui-kit";
import * as Sentry from "@sentry/nextjs";
import { siApple, siGoogle } from "simple-icons";

import { SocialIcon } from "@/components/social-icon";
import { TurnstileWidget } from "@/components/turnstile-widget";
import { createBrowserSupabaseClient } from "@/lib/supabase/browser";
import {
  isCaptchaError,
  isInvalidCredentialsError,
  isRateLimitError,
  isWeakOrReusedPasswordError,
} from "@/lib/supabase-auth-errors";

interface SupabaseAuthFormProps {
  title: string;
  signUpTitle: string;
  defaultView: "sign-in" | "sign-up";
  signInHref: string;
  signUpHref: string;
  completePath: string;
  emailRedirectToPath?: string;
  ssoCallbackPath: string;
  beforeCompleteRedirect?: () => void;
  appleEnabled?: boolean;
  googleEnabled?: boolean;
}

type View = "sign-in" | "sign-up";

function appendCurrentSearch(path: string): string {
  if (typeof window === "undefined" || !window.location.search) return path;
  return `${path}${path.includes("?") ? "&" : "?"}${window.location.search.slice(1)}`;
}

export function SupabaseAuthForm({
  title,
  signUpTitle,
  defaultView,
  signInHref,
  signUpHref,
  completePath,
  emailRedirectToPath,
  ssoCallbackPath,
  beforeCompleteRedirect,
  appleEnabled = true,
  googleEnabled = false,
}: SupabaseAuthFormProps) {
  const router = useRouter();
  const supabase = useMemo(() => createBrowserSupabaseClient(), []);
  const [view, setView] = useState<View>(defaultView);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [usePasscode, setUsePasscode] = useState(false);
  const [passcodeSent, setPasscodeSent] = useState(false);
  const [passcode, setPasscode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submittingProvider, setSubmittingProvider] = useState<"google" | "apple" | null>(null);
  const [captchaToken, setCaptchaToken] = useState<string | undefined>(undefined);
  // Bumped to remount Turnstile after a rejection — tokens are single-use and
  // clearing state alone leaves the Cloudflare widget in a "solved" UI state.
  const [captchaResetKey, setCaptchaResetKey] = useState(0);

  // Only gate submit when a site key is configured; local/preview without one
  // render no widget, so requiring a token would deadlock the form.
  const captchaRequired = Boolean(process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY);

  const resetCaptcha = useCallback(() => {
    setCaptchaToken(undefined);
    setCaptchaResetKey((key) => key + 1);
  }, []);

  const handleCaptchaExpire = useCallback(() => setCaptchaToken(undefined), []);

  function resetPasscodeFlow() {
    setUsePasscode(false);
    setPasscodeSent(false);
    setPasscode("");
    setError(null);
    setNotice(null);
    resetCaptcha();
  }

  function reportPasswordSignInFailure(signInError: { code?: string; message: string; status?: number }): void {
    // Never attach the submitted email — stuffing traffic makes it attacker-
    // controlled, and on a typo it is a real member address (PLA-1062).
    if (isInvalidCredentialsError(signInError) || isCaptchaError(signInError) || isRateLimitError(signInError)) {
      Sentry.captureMessage("password sign-in rejected (expected)", {
        level: "warning",
        tags: { area: "auth", flow: "password-sign-in", code: signInError.code ?? "unknown" },
      });
      return;
    }
    Sentry.captureException(signInError, { tags: { area: "auth", flow: "password-sign-in" } });
  }

  useEffect(() => {
    let cancelled = false;
    void supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (cancelled) return;
      if (sessionError) {
        // biome-ignore lint/suspicious/noConsole: client-side observability
        console.error("[auth-app]", "Supabase session check failed", sessionError);
        Sentry.captureException(sessionError, { tags: { area: "auth", flow: "session-check" } });
        return;
      }
      if (data.session) {
        beforeCompleteRedirect?.();
        router.replace(appendCurrentSearch(completePath));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [beforeCompleteRedirect, completePath, router, supabase]);

  // Surface a failed server-side SSO exchange: /sso-callback redirects back here
  // with ?auth_error=sso when it couldn't complete the sign-in.
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (new URLSearchParams(window.location.search).get("auth_error") === "sso") {
      setError("Sign-in could not be completed. Please try signing in again.");
    }
  }, []);

  async function submitSignIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    if (captchaRequired && !captchaToken) {
      setError("Please complete the captcha and try again.");
      return;
    }
    setIsSubmitting(true);
    Sentry.addBreadcrumb({ category: "auth", level: "info", message: "password sign-in submitted" });
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email,
      password,
      options: captchaToken ? { captchaToken } : undefined,
    });
    setIsSubmitting(false);
    if (signInError) {
      reportPasswordSignInFailure(signInError);
      setError(
        isInvalidCredentialsError(signInError)
          ? "Invalid email or password. Please try again."
          : isCaptchaError(signInError)
            ? "CAPTCHA verification failed. Please try again."
            : isRateLimitError(signInError)
              ? "Too many attempts. Please wait a moment and try again."
              : signInError.message,
      );
      resetCaptcha();
      return;
    }
    beforeCompleteRedirect?.();
    router.push(appendCurrentSearch(completePath));
  }

  async function submitSignUp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    if (captchaRequired && !captchaToken) {
      setError("Please complete the captcha and try again.");
      return;
    }
    setIsSubmitting(true);
    const redirectTo = `${window.location.origin}${emailRedirectToPath ?? completePath}`;
    Sentry.addBreadcrumb({ category: "auth", level: "info", message: "sign-up submitted" });
    const { data, error: signUpError } = await supabase.auth.signUp({
      email,
      password,
      options: { emailRedirectTo: redirectTo, ...(captchaToken ? { captchaToken } : {}) },
    });
    setIsSubmitting(false);
    if (signUpError) {
      if (isWeakOrReusedPasswordError(signUpError) || isRateLimitError(signUpError) || isCaptchaError(signUpError)) {
        Sentry.captureMessage("sign-up rejected (expected)", {
          level: "warning",
          tags: { area: "auth", flow: "sign-up", code: signUpError.code ?? "unknown" },
        });
      } else {
        Sentry.captureException(signUpError, { tags: { area: "auth", flow: "sign-up" } });
      }
      setError(signUpError.message);
      resetCaptcha();
      return;
    }
    if (data.session) {
      beforeCompleteRedirect?.();
      router.push(appendCurrentSearch(completePath));
      return;
    }
    setNotice("Check your email to finish creating your account.");
  }

  async function signInWithProvider(provider: "apple" | "google") {
    setError(null);
    setNotice(null);
    setSubmittingProvider(provider);
    beforeCompleteRedirect?.();
    Sentry.addBreadcrumb({ category: "auth", level: "info", message: `oauth sign-in started: ${provider}` });
    // skipBrowserRedirect so we can confirm the PKCE code_verifier cookie was
    // actually written before navigating away, then redirect manually. The
    // verifier write inside signInWithOAuth can silently fail (supabase/ssr#55,
    // esp. on a second sign-in), which leaves the callback with no verifier and
    // an "invalid flow state" exchange (PLAYAOS-AUTH-2/3/4). This diagnostic
    // tells us write-vs-not on the next attempt.
    const { data, error: oauthError } = await supabase.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo: `${window.location.origin}${appendCurrentSearch(ssoCallbackPath)}`,
        skipBrowserRedirect: true,
      },
    });
    if (oauthError || !data?.url) {
      setSubmittingProvider(null);
      // No error but no redirect URL is still a failure — report it and show a
      // message instead of returning silently.
      const failure = oauthError ?? new Error("OAuth sign-in returned no redirect URL");
      Sentry.captureException(failure, { tags: { area: "auth", flow: "oauth-sign-in", provider } });
      setError(oauthError?.message ?? "Could not start sign-in. Please try again.");
      return;
    }
    // Names/booleans only — never cookie values (the verifier is a secret).
    const oauthCookieNames = document.cookie
      .split(";")
      .map((entry) => entry.split("=")[0]?.trim() ?? "")
      .filter((name) => name.startsWith("sb-"));
    const verifierDiagnostic = {
      authCookieCount: oauthCookieNames.length,
      hasVerifierCookie: oauthCookieNames.some((name) => name.includes("code-verifier")),
    };
    Sentry.addBreadcrumb({
      category: "auth",
      level: "info",
      message: "oauth sign-in: pkce verifier write check",
      data: verifierDiagnostic,
    });
    if (!verifierDiagnostic.hasVerifierCookie) {
      Sentry.captureMessage("oauth sign-in: pkce verifier write check", {
        level: "warning",
        tags: { area: "auth", flow: "oauth-sign-in", provider },
        extra: verifierDiagnostic,
      });
      // Preserve failed-write diagnostics across the immediate provider navigation.
      await Sentry.flush(2000);
    }
    window.location.assign(data.url);
  }

  async function requestPasscode(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    setError(null);
    setNotice(null);
    if (captchaRequired && !captchaToken) {
      setError("Please complete the captcha and try again.");
      return;
    }
    setIsSubmitting(true);
    const normalizedEmail = email.trim();
    Sentry.addBreadcrumb({ category: "auth", level: "info", message: "passcode requested" });
    // shouldCreateUser:false → sign-in only; Supabase rejects unknown emails.
    let otpError: Awaited<ReturnType<typeof supabase.auth.signInWithOtp>>["error"];
    try {
      ({ error: otpError } = await supabase.auth.signInWithOtp({
        email: normalizedEmail,
        options: { shouldCreateUser: false, ...(captchaToken ? { captchaToken } : {}) },
      }));
    } catch (err) {
      // A thrown request (network fault, client bug) must not escape the submit handler unreported.
      Sentry.captureException(err, { tags: { area: "auth", flow: "passcode-request" } });
      setError("We couldn't send a sign-in code. Check your connection and try again.");
      return;
    } finally {
      setIsSubmitting(false);
      // The token is single-use whatever the outcome, a throw included: a retry or a resend needs a new one.
      resetCaptcha();
    }
    // Hide email enumeration: the "no such user" signal (otp_disabled) is swallowed
    // so unknown and known emails advance identically. Real faults (rate limit,
    // network, misconfig) still surface.
    if (otpError && otpError.code !== "otp_disabled") {
      Sentry.captureException(otpError, { tags: { area: "auth", flow: "passcode-request" } });
      setError(otpError.message);
      return;
    }
    setPasscodeSent(true);
    setNotice(`If an account exists for ${normalizedEmail}, we sent a sign-in code.`);
  }

  async function verifyPasscode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setIsSubmitting(true);
    Sentry.addBreadcrumb({ category: "auth", level: "info", message: "passcode verify submitted" });
    const { error: verifyError } = await supabase.auth.verifyOtp({
      email: email.trim(),
      token: passcode.trim(),
      type: "email",
    });
    setIsSubmitting(false);
    if (verifyError) {
      // A wrong or expired code is expected user error, not a fault — don't page Sentry.
      const expected = verifyError.code === "otp_expired" || verifyError.status === 401 || verifyError.status === 403;
      if (!expected) {
        Sentry.captureException(verifyError, { tags: { area: "auth", flow: "passcode-verify" } });
      }
      setError(verifyError.message);
      return;
    }
    beforeCompleteRedirect?.();
    router.push(appendCurrentSearch(completePath));
  }

  const isSignUp = view === "sign-up";
  const hasOauth = appleEnabled || googleEnabled;
  const showPasscode = !isSignUp && usePasscode;

  return (
    <section className="auth-card auth-stagger mx-auto w-full max-w-md">
      <header>
        <h1 className="auth-title">{isSignUp ? signUpTitle : title}</h1>
        <p className="auth-sub">
          {isSignUp ? "A few details and you're on the playa." : "Welcome back — sign in to continue."}
        </p>
      </header>

      {error || notice ? (
        <div className="flex flex-col gap-2">
          {error ? (
            <div role="alert" className="alert alert-error py-2.5 text-sm">
              {error}
            </div>
          ) : null}
          {notice ? (
            <div role="status" className="alert alert-info py-2.5 text-sm">
              {notice}
            </div>
          ) : null}
        </div>
      ) : null}

      {showPasscode ? (
        passcodeSent ? (
          <form className="flex flex-col gap-4" onSubmit={verifyPasscode}>
            <div>
              <label className="auth-label" htmlFor="passcode">
                Sign-in code
              </label>
              <input
                id="passcode"
                className="auth-input tracking-[0.4em]"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="8-digit code"
                pattern="[0-9]{8}"
                minLength={8}
                maxLength={8}
                value={passcode}
                onChange={(event) => setPasscode(event.target.value.replace(/\D/g, ""))}
                // biome-ignore lint/a11y/noAutofocus: code field is the sole focus target after email send
                autoFocus
                required
              />
            </div>

            <Button type="submit" variant="primary" size="lg" className="mt-1 w-full" disabled={isSubmitting}>
              {isSubmitting ? <span className="loading loading-spinner loading-sm" /> : null}
              Verify code
            </Button>

            <div className="flex justify-between text-base-content/70 text-sm">
              <button
                type="button"
                className="link link-hover"
                disabled={isSubmitting}
                onClick={() => {
                  setPasscodeSent(false);
                  setPasscode("");
                  setError(null);
                  setNotice(null);
                }}
              >
                Use a different email
              </button>
              <button
                type="button"
                className="link link-hover"
                disabled={isSubmitting || (captchaRequired && !captchaToken)}
                onClick={() => {
                  setPasscode("");
                  void requestPasscode();
                }}
              >
                Resend code
              </button>
            </div>

            {/* Resending is a new code request, so it needs its own captcha token. */}
            <TurnstileWidget key={captchaResetKey} onVerify={setCaptchaToken} onExpire={handleCaptchaExpire} />
          </form>
        ) : (
          <form className="flex flex-col gap-4" onSubmit={requestPasscode}>
            <div>
              <label className="auth-label" htmlFor="email">
                Email
              </label>
              <input
                id="email"
                className="auth-input"
                type="email"
                autoComplete="email"
                placeholder="you@camp.org"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
              />
            </div>

            <TurnstileWidget key={captchaResetKey} onVerify={setCaptchaToken} onExpire={handleCaptchaExpire} />

            <Button
              type="submit"
              variant="primary"
              size="lg"
              className="mt-1 w-full"
              disabled={isSubmitting || (captchaRequired && !captchaToken)}
            >
              {isSubmitting ? <span className="loading loading-spinner loading-sm" /> : null}
              Email me a code
            </Button>

            <button type="button" className="link link-hover text-center text-sm" onClick={resetPasscodeFlow}>
              Sign in with a password instead
            </button>
          </form>
        )
      ) : (
        <form className="flex flex-col gap-4" onSubmit={isSignUp ? submitSignUp : submitSignIn}>
          <div>
            <label className="auth-label" htmlFor="email">
              Email
            </label>
            <input
              id="email"
              className="auth-input"
              type="email"
              autoComplete="email"
              placeholder="you@camp.org"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
          </div>

          <div>
            <label className="auth-label" htmlFor="password">
              Password
            </label>
            <input
              id="password"
              className="auth-input"
              type="password"
              autoComplete={isSignUp ? "new-password" : "current-password"}
              placeholder={isSignUp ? "At least 8 characters" : "••••••••"}
              minLength={8}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
          </div>

          {!isSignUp ? (
            <TurnstileWidget key={captchaResetKey} onVerify={setCaptchaToken} onExpire={handleCaptchaExpire} />
          ) : null}

          <Button
            type="submit"
            variant="primary"
            size="lg"
            className="mt-1 w-full"
            disabled={isSubmitting || (!isSignUp && captchaRequired && !captchaToken)}
          >
            {isSubmitting ? <span className="loading loading-spinner loading-sm" /> : null}
            {isSignUp ? "Create account" : "Sign in"}
          </Button>

          {!isSignUp ? (
            <button
              type="button"
              className="link link-hover text-center text-sm"
              onClick={() => {
                setError(null);
                setNotice(null);
                setUsePasscode(true);
                resetCaptcha();
              }}
            >
              Email me a one-time code instead
            </button>
          ) : null}
        </form>
      )}

      {hasOauth ? (
        <div>
          <div className="divider my-0 text-base-content/40 text-xs">or</div>
          <div className="mt-3 grid gap-2">
            {googleEnabled ? (
              <button
                type="button"
                className="btn w-full gap-2 border border-base-300 bg-base-100 shadow-sm hover:bg-base-200"
                disabled={submittingProvider !== null || isSubmitting}
                onClick={() => signInWithProvider("google")}
              >
                {submittingProvider === "google" ? (
                  <span className="loading loading-spinner loading-sm" />
                ) : (
                  <SocialIcon icon={siGoogle} />
                )}
                Continue with Google
              </button>
            ) : null}
            {appleEnabled ? (
              <button
                type="button"
                className="btn w-full gap-2 border border-base-300 bg-base-100 shadow-sm hover:bg-base-200"
                disabled={submittingProvider !== null || isSubmitting}
                onClick={() => signInWithProvider("apple")}
              >
                {submittingProvider === "apple" ? (
                  <span className="loading loading-spinner loading-sm" />
                ) : (
                  <SocialIcon icon={siApple} />
                )}
                Continue with Apple
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      <div className="text-center text-base-content/70 text-sm">
        {isSignUp ? (
          <Link
            className="link link-hover font-medium"
            href={signInHref}
            onClick={(event) => {
              if (signInHref === "#") {
                event.preventDefault();
                setView("sign-in");
              }
            }}
          >
            Already have an account? <span className="text-primary">Sign in</span>
          </Link>
        ) : (
          <Link
            className="link link-hover font-medium"
            href={signUpHref}
            onClick={(event) => {
              if (signUpHref === "#") {
                event.preventDefault();
                resetPasscodeFlow();
                setView("sign-up");
              }
            }}
          >
            Need an account? <span className="text-primary">Sign up</span>
          </Link>
        )}
      </div>
    </section>
  );
}
