"use client";

import { useState } from "react";

import Image from "next/image";
import { useRouter } from "next/navigation";

import type { Result } from "@playa-os/portal-infra/errors/result";
import { Button } from "@playaos/ui-kit";
import { KeyRound } from "lucide-react";

export interface PasswordGateActions {
  setPasswordAndMarkDone: (password: string) => Promise<Result<void>>;
  skipPasswordGate: () => Promise<Result<void>>;
}

export function PasswordGate({
  memberName,
  actions,
  logoSrc,
}: {
  memberName: string;
  actions: PasswordGateActions;
  logoSrc?: string;
}) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSetPassword(e?: React.FormEvent) {
    e?.preventDefault();
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setIsSubmitting(true);
    setError(null);
    const result = await actions.setPasswordAndMarkDone(password);
    if (result.success) {
      router.refresh();
    } else {
      setError(result.error ?? "Something went wrong. Please try again.");
      setIsSubmitting(false);
    }
  }

  async function handleSkip() {
    setIsSubmitting(true);
    setError(null);
    const result = await actions.skipPasswordGate();
    if (result.success) {
      router.refresh();
    } else {
      setError(result.error ?? "Something went wrong. Please try again.");
      setIsSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-[60vh] items-center justify-center p-8">
      <div className="max-w-md space-y-6 text-center">
        <div className="flex justify-center">
          <Image
            src={logoSrc ?? "/logo-nav.png"}
            alt=""
            width={1024}
            height={1024}
            className="fade-in h-48 w-48 animate-in object-contain drop-shadow-xl duration-700 sm:h-64 sm:w-64"
            priority
          />
        </div>

        <div>
          <h1 className="font-bold text-2xl">Set up your password{memberName ? `, ${memberName}` : ""}</h1>
          <p className="mt-2 text-base-content/60">
            You signed in with an email code. Set a password so you can log in directly next time.
          </p>
        </div>

        {error && (
          <div role="alert" className="alert alert-error text-sm">
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSetPassword} className="space-y-3 text-left">
          <fieldset className="fieldset">
            <label className="fieldset-legend" htmlFor="password">
              New password
            </label>
            <input
              id="password"
              name="password"
              type="password"
              autoComplete="new-password"
              className="input input-bordered w-full"
              placeholder="At least 8 characters"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={isSubmitting}
              minLength={8}
            />
          </fieldset>

          <fieldset className="fieldset">
            <label className="fieldset-legend" htmlFor="confirm-password">
              Confirm password
            </label>
            <input
              id="confirm-password"
              name="confirm-password"
              type="password"
              autoComplete="new-password"
              className="input input-bordered w-full"
              placeholder="Re-enter your password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              disabled={isSubmitting}
              minLength={8}
            />
          </fieldset>

          <Button
            type="submit"
            variant="primary"
            size="lg"
            className="w-full"
            disabled={isSubmitting || !password || !confirmPassword}
          >
            {isSubmitting ? (
              <span className="loading loading-spinner" />
            ) : (
              <>
                <KeyRound className="h-5 w-5" />
                Set password
              </>
            )}
          </Button>
        </form>

        <div>
          <Button
            type="button"
            variant="ghost"
            size="lg"
            className="w-full"
            onClick={handleSkip}
            disabled={isSubmitting}
          >
            Skip — I'll keep using email codes
          </Button>
        </div>

        <p className="text-base-content/40 text-xs">You can always set a password later in your account settings.</p>
      </div>
    </div>
  );
}
