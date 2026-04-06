"use client";

import { useState } from "react";

import { Mail } from "lucide-react";

import { APPLY_SIGNUP_DEFAULTS, type ApplySignupBlok, applySignupBlokText as blokText } from "@/lib/cms/apply";

import { useApplyAuth } from "../hooks/use-apply-auth";

export function SignupEmailForm({ blok }: { blok: ApplySignupBlok }) {
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [marketingOptIn, setMarketingOptIn] = useState(false);
  const { sendCode, verifyCode, resendCode, status, error, isFetching, clerkReady } = useApplyAuth();

  const d = APPLY_SIGNUP_DEFAULTS.email_form;
  const title = blokText(blok, "title", d.title);
  const subtitle = blokText(blok, "subtitle", d.subtitle);
  const buttonText = blokText(blok, "button_text", d.button_text);
  const optInText = blokText(blok, "opt_in_text", d.opt_in_text);
  const footerText = blokText(blok, "footer_text", d.footer_text);
  const successTitle = blokText(blok, "success_title", d.success_title);
  const successBody = blokText(blok, "success_body", d.success_body);

  const isLoading = status === "sending" || status === "success" || isFetching;

  async function handleEmailSubmit(e: React.FormEvent) {
    e.preventDefault();
    await sendCode(email.trim(), firstName.trim(), lastName.trim(), marketingOptIn);
  }

  async function handleCodeSubmit(e: React.FormEvent) {
    e.preventDefault();
    await verifyCode(code);
  }

  if (status === "verifying") {
    return (
      <div className="space-y-4">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-primary/10">
          <Mail className="h-6 w-6 text-primary" />
        </div>
        <div className="text-center">
          <h3 className="font-semibold text-lg">{successTitle}</h3>
          <p className="text-base-content/60 text-sm">We sent a verification code to {email}</p>
        </div>

        <form onSubmit={handleCodeSubmit} className="space-y-4">
          {error && (
            <div role="alert" className="alert alert-error">
              <span>{error}</span>
            </div>
          )}

          <fieldset className="fieldset">
            <legend className="fieldset-legend text-base-content text-sm">Verification Code</legend>
            <input
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="Enter 6-digit code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className="input input-bordered w-full text-center font-mono tracking-widest"
              maxLength={6}
              required
            />
          </fieldset>

          <button type="submit" className="btn btn-primary w-full" disabled={isFetching || code.length < 6}>
            {isFetching ? (
              <>
                <span className="loading loading-spinner loading-sm" />
                Verifying...
              </>
            ) : (
              "Verify & Continue"
            )}
          </button>
        </form>

        <p className="text-center text-base-content/60 text-sm">
          Didn&apos;t receive it?{" "}
          <button type="button" className="text-primary underline hover:no-underline" onClick={resendCode}>
            Resend code
          </button>
        </p>
      </div>
    );
  }

  if (status === "success") {
    return (
      <div className="space-y-4 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-success/10">
          <Mail className="h-6 w-6 text-success" />
        </div>
        <div>
          <h3 className="font-semibold text-lg">Verified!</h3>
          <p className="text-base-content/60 text-sm">{successBody}</p>
        </div>
        <span className="loading loading-spinner loading-md" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <h3 className="font-semibold text-lg">{title}</h3>
        <p className="text-base-content/60 text-sm">{subtitle}</p>
      </div>

      <form onSubmit={handleEmailSubmit} className="space-y-4">
        {error && (
          <div role="alert" className="alert alert-error">
            <span>{error}</span>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <fieldset className="fieldset">
            <label htmlFor="signup-first-name" className="fieldset-legend text-base-content text-sm">
              First Name
            </label>
            <input
              id="signup-first-name"
              type="text"
              placeholder="First"
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              required
              disabled={isLoading}
              className="input input-bordered w-full border-base-300"
              autoComplete="given-name"
            />
          </fieldset>
          <fieldset className="fieldset">
            <label htmlFor="signup-last-name" className="fieldset-legend text-base-content text-sm">
              Last Name
            </label>
            <input
              id="signup-last-name"
              type="text"
              placeholder="Last"
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
              required
              disabled={isLoading}
              className="input input-bordered w-full border-base-300"
              autoComplete="family-name"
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
            autoComplete="email"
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

        <button
          type="submit"
          className="btn btn-primary w-full"
          disabled={isLoading || !firstName.trim() || !lastName.trim() || !email.trim() || !clerkReady}
        >
          {isLoading ? (
            <>
              <span className="loading loading-spinner loading-sm" />
              Sending...
            </>
          ) : (
            buttonText
          )}
        </button>

        <p className="text-center text-base-content/60 text-xs">{footerText}</p>
      </form>

      {/* Required for sign-up flows — Clerk's bot protection */}
      <div id="clerk-captcha" />
    </div>
  );
}
