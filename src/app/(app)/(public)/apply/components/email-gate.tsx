"use client";

import { useState } from "react";

import { Button } from "@playaos/ui-kit";
import { Mail } from "lucide-react";

import { useApplyAuth } from "../hooks/use-apply-auth";

export function EmailGate() {
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [marketingOptIn, setMarketingOptIn] = useState(false);
  const { sendCode, verifyCode, resendCode, status, error, isFetching, supabaseReady } = useApplyAuth();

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
          <h3 className="font-semibold text-lg">Check Your Email</h3>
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

          <Button
            type="submit"
            variant="primary"
            className="w-full"
            disabled={isFetching || code.length < 6}
            loading={isFetching}
            loadingLabel={
              <>
                <span className="loading loading-spinner loading-sm" />
                Verifying...
              </>
            }
          >
            Verify & Continue
          </Button>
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
          <p className="text-base-content/60 text-sm">Loading your application...</p>
        </div>
        <span className="loading loading-spinner loading-md" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <h3 className="font-semibold text-lg">Let&apos;s Get Started</h3>
        <p className="text-base-content/60 text-sm">Enter your email to begin or continue your application</p>
      </div>

      <form onSubmit={handleEmailSubmit} className="space-y-4">
        {error && (
          <div role="alert" className="alert alert-error">
            <span>{error}</span>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <fieldset className="fieldset">
            <label htmlFor="gate-first-name" className="fieldset-legend text-base-content text-sm">
              First Name
            </label>
            <input
              id="gate-first-name"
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
            <label htmlFor="gate-last-name" className="fieldset-legend text-base-content text-sm">
              Last Name
            </label>
            <input
              id="gate-last-name"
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
          <span className="text-base-content/80 text-sm">Send me updates about camp events and community news</span>
        </label>

        <Button
          type="submit"
          variant="primary"
          className="w-full"
          disabled={isLoading || !firstName.trim() || !lastName.trim() || !email.trim() || !supabaseReady}
          loading={isLoading}
          loadingLabel={
            <>
              <span className="loading loading-spinner loading-sm" />
              Sending...
            </>
          }
        >
          Continue with Email
        </Button>

        <p className="text-center text-base-content/60 text-xs">
          We&apos;ll send you a verification code to access your application.
        </p>
      </form>
    </div>
  );
}
