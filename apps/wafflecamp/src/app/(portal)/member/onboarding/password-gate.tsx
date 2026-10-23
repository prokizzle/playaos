"use client";

import { useState } from "react";

import { useRouter } from "next/navigation";

import type { Result } from "@/lib/errors/result";

export interface PasswordGateActions {
  setPassword: (password: string) => Promise<Result<void>>;
  skip: () => Promise<Result<void>>;
}

export function PasswordGate({
  actions,
  accountSettingsUrl,
}: {
  actions: PasswordGateActions;
  accountSettingsUrl?: string;
}) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }

    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setIsSubmitting(true);
    const result = await actions.setPassword(password);
    if (result.success) {
      router.refresh();
    } else {
      setError(result.error ?? "Something went wrong. Please try again.");
      setIsSubmitting(false);
    }
  }

  async function handleSkip() {
    setError(null);
    setIsSubmitting(true);
    const result = await actions.skip();
    if (result.success) {
      router.refresh();
    } else {
      setError(result.error ?? "Something went wrong. Please try again.");
      setIsSubmitting(false);
    }
  }

  if (accountSettingsUrl) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center p-8">
        <div className="w-full max-w-md space-y-6 text-center">
          <h1 className="font-bold text-2xl">Your sign-in options</h1>
          <p className="text-base-content/60">
            PlayaOS manages your sign-in. You can set or change your password in account settings, or continue using
            your current sign-in method. Password setup is optional.
          </p>
          <a className="btn btn-outline w-full" href={accountSettingsUrl} target="_blank" rel="noopener noreferrer">
            Open account settings
          </a>
          <p className="text-base-content/60 text-sm">Account settings opens in a new tab. Return here to continue.</p>
          {error && (
            <div role="alert" className="alert alert-error text-sm">
              {error}
            </div>
          )}
          <button type="button" className="btn btn-primary w-full" disabled={isSubmitting} onClick={handleSkip}>
            {isSubmitting ? "Continuing…" : "Continue"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-[60vh] items-center justify-center p-8">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center">
          <h1 className="font-bold text-2xl">Set a Password</h1>
          <p className="mt-2 text-base-content/60">
            Logging in with a magic link is convenient, but you'll need to request a new one each time. Setting a
            password lets you sign in anytime without waiting for an email.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div className="alert alert-error text-sm">
              <span>{error}</span>
            </div>
          )}

          <fieldset className="fieldset">
            <label className="fieldset-legend" htmlFor="password">
              Password
            </label>
            <input
              id="password"
              type="password"
              className="input input-bordered w-full"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={isSubmitting}
              autoComplete="new-password"
            />
          </fieldset>

          <fieldset className="fieldset">
            <label className="fieldset-legend" htmlFor="confirm-password">
              Confirm Password
            </label>
            <input
              id="confirm-password"
              type="password"
              className="input input-bordered w-full"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              disabled={isSubmitting}
              autoComplete="new-password"
            />
          </fieldset>

          <button type="submit" disabled={isSubmitting} className="btn btn-primary w-full">
            {isSubmitting ? <span className="loading loading-spinner" /> : "Set Password"}
          </button>
        </form>

        <div className="text-center">
          <button type="button" onClick={handleSkip} disabled={isSubmitting} className="btn btn-ghost btn-sm">
            Skip for now
          </button>
        </div>
      </div>
    </div>
  );
}
