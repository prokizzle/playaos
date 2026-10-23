"use client";

import { useState } from "react";

import { Mail } from "lucide-react";

import { TurnstileWidget } from "@/components/turnstile-widget";
import type { PlayaosBackend } from "@/lib/playaos/flag";
import { APPLY_SIGNUP_DEFAULTS, type ApplySignupBlok, blokText } from "@/lib/storyblok/apply-signup";

import { ApplyGoogleButton } from "../components/apply-google-button";
import { type MagicLinkActions, useMagicLinkSubmit } from "../use-magic-link-submit";

export interface SignupEmailFormActions extends MagicLinkActions {}

export function SignupEmailForm({
  blok,
  actions,
  backend,
}: {
  blok: ApplySignupBlok;
  actions: SignupEmailFormActions;
  backend?: PlayaosBackend;
}) {
  const [email, setEmail] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [marketingOptIn, setMarketingOptIn] = useState(false);

  const {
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
  } = useMagicLinkSubmit(actions);

  const d = APPLY_SIGNUP_DEFAULTS.email_form;
  const title = blokText(blok, "title", d.title);
  const subtitle = blokText(blok, "subtitle", d.subtitle);
  const buttonText = blokText(blok, "button_text", d.button_text);
  const optInText = blokText(blok, "opt_in_text", d.opt_in_text);
  const footerText = blokText(blok, "footer_text", d.footer_text);
  const successTitle = blokText(blok, "success_title", d.success_title);
  const successBody = blokText(blok, "success_body", d.success_body);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submit({ email, firstName, lastName, marketingOptIn });
  };

  const handleTryAgain = () => {
    if (secondsUntilRetry > 0) return;
    reset();
    setEmail("");
  };

  if (sent) {
    return (
      <div className="space-y-4 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-primary/10">
          <Mail className="h-6 w-6 text-primary" />
        </div>
        <div>
          <h3 className="font-semibold text-lg">{successTitle}</h3>
          <p className="text-base-content/60 text-sm">We sent a magic link to {email}</p>
        </div>
        <div className="space-y-2 text-base-content/60 text-sm">
          <p>{successBody}</p>
          <p>
            Didn&apos;t receive it?{" "}
            {secondsUntilRetry > 0 ? (
              <span className="text-base-content/40">Try again in {secondsUntilRetry}s</span>
            ) : (
              <button type="button" className="text-primary underline hover:no-underline" onClick={handleTryAgain}>
                Try again
              </button>
            )}
          </p>
        </div>
      </div>
    );
  }

  // Submit is gated when: in-flight, fields missing, captcha pending (only in
  // prod where the env key is set), or the rate-limit cooldown is active.
  const submitDisabled =
    isLoading || !email || !firstName || !lastName || secondsUntilRetry > 0 || (captchaRequired && !captchaToken);

  return (
    <div className="space-y-4">
      <div>
        <h3 className="font-semibold text-lg">{title}</h3>
        <p className="text-base-content/60 text-sm">{subtitle}</p>
      </div>

      <ApplyGoogleButton backend={backend} />
      <div className="divider text-base-content/60 text-xs uppercase">or</div>

      <form onSubmit={handleSubmit} className="space-y-4">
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

        <div className="grid grid-cols-2 gap-3">
          <fieldset className="fieldset">
            <legend className="fieldset-legend text-base-content text-sm">First Name</legend>
            <input
              type="text"
              placeholder="Jane"
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              required
              disabled={isLoading}
              className="input input-bordered w-full border-base-300"
            />
          </fieldset>

          <fieldset className="fieldset">
            <legend className="fieldset-legend text-base-content text-sm">Last Name</legend>
            <input
              type="text"
              placeholder="Smith"
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
              required
              disabled={isLoading}
              className="input input-bordered w-full border-base-300"
            />
          </fieldset>
        </div>

        <fieldset className="fieldset">
          <legend className="fieldset-legend text-base-content text-sm">Email Address</legend>
          <input
            id="email"
            type="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            disabled={isLoading}
            className="input input-bordered w-full border-base-300"
          />
        </fieldset>

        <label className="flex cursor-pointer items-start gap-3">
          <input
            type="checkbox"
            className="checkbox mt-0.5"
            checked={marketingOptIn}
            onChange={(e) => setMarketingOptIn(e.target.checked)}
            disabled={isLoading}
          />
          <span className="text-base-content/80 text-sm">{optInText}</span>
        </label>

        <TurnstileWidget key={captchaResetKey} onVerify={setCaptchaToken} onExpire={clearCaptchaToken} />

        <button
          type="submit"
          className="btn w-full border-none bg-primary text-primary-foreground hover:bg-primary/90"
          disabled={submitDisabled}
        >
          {isLoading ? (
            <>
              <span className="loading loading-spinner loading-sm" />
              Sending...
            </>
          ) : secondsUntilRetry > 0 ? (
            `Try again in ${secondsUntilRetry}s`
          ) : (
            buttonText
          )}
        </button>

        <p className="text-center text-base-content/60 text-xs">{footerText}</p>
      </form>
    </div>
  );
}
