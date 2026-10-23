"use client";

import { useCallback, useEffect, useState } from "react";

import Image from "next/image";
import Link from "next/link";

import { useFormStatus } from "react-dom";

import { forgotPassword } from "@/app/(auth)/login/password-actions";
import { logError } from "@/lib/errors/logger";
import { getLocalStorageValue, removeLocalStorageValue, setLocalStorageValue } from "@/lib/local-storage.client";

const RETRY_COOLDOWN_SECONDS = 15;
const COOLDOWN_STORAGE_KEY = "waffles:forgot-password:cooldown-ends-at";

function getFutureCooldown(rawValue: string | null, currentTime: number) {
  if (rawValue === null) return null;

  const cooldownTime = Number(rawValue);
  return Number.isFinite(cooldownTime) && cooldownTime > currentTime ? cooldownTime : null;
}

function SubmitButton({ cooldownSeconds }: { cooldownSeconds: number }) {
  const { pending } = useFormStatus();

  if (cooldownSeconds > 0) {
    return (
      <button type="submit" className="btn border-none bg-primary text-primary-content hover:bg-primary/90" disabled>
        Try again in {cooldownSeconds}s
      </button>
    );
  }

  return (
    <button
      type="submit"
      className="btn border-none bg-primary text-primary-content hover:bg-primary/90"
      disabled={pending}
    >
      {pending ? <span className="loading loading-spinner loading-sm" /> : null}
      {pending ? "Sending\u2026" : "Send reset link"}
    </button>
  );
}

export default function ForgotPasswordPage() {
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [cooldownEndsAt, setCooldownEndsAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const currentTime = Date.now();
    const storedCooldownEndsAt = getFutureCooldown(getLocalStorageValue(COOLDOWN_STORAGE_KEY), currentTime);

    if (storedCooldownEndsAt === null) {
      removeLocalStorageValue(COOLDOWN_STORAGE_KEY);
      return;
    }

    setNow(currentTime);
    setCooldownEndsAt(storedCooldownEndsAt);
  }, []);

  // Tick once a second while a cooldown is active. Matching the pattern in
  // useMagicLinkSubmit.ts — self-cleaning interval that nulls out when lapsed.
  useEffect(() => {
    if (cooldownEndsAt === null || cooldownEndsAt <= Date.now()) {
      if (cooldownEndsAt !== null) {
        setCooldownEndsAt(null);
        removeLocalStorageValue(COOLDOWN_STORAGE_KEY);
      }
      return;
    }
    setNow(Date.now());
    const interval = setInterval(() => {
      const next = Date.now();
      setNow(next);
      if (cooldownEndsAt <= next) {
        setCooldownEndsAt(null);
        removeLocalStorageValue(COOLDOWN_STORAGE_KEY);
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [cooldownEndsAt]);

  const cooldownSeconds = cooldownEndsAt === null ? 0 : Math.max(0, Math.ceil((cooldownEndsAt - now) / 1000));
  const startCooldown = useCallback(() => {
    const startedAt = Date.now();
    const endsAt = startedAt + RETRY_COOLDOWN_SECONDS * 1000;

    setNow(startedAt);
    setCooldownEndsAt(endsAt);
    setLocalStorageValue(COOLDOWN_STORAGE_KEY, String(endsAt));
  }, []);

  const handleSubmit = useCallback(
    async (formData: FormData) => {
      // Guard: already cooling down
      if (cooldownEndsAt !== null && cooldownEndsAt > Date.now()) return;

      try {
        setError(null);
        const result = await forgotPassword(formData);
        if (result?.error) {
          setError(result.error);
        } else {
          setSent(true);
        }
        // Start cooldown after every submit — the server returns success
        // for all non-exception cases (including undeliverable emails) to
        // avoid leaking whether an address exists. The cooldown prevents
        // hammering Supabase's SMTP and generating WAFFLES-ADMIN-62 noise.
        startCooldown();
      } catch (err) {
        logError(err, { action: "forgotPassword" });
        setError(err instanceof Error ? err.message : "An unexpected error occurred");
        startCooldown();
      }
    },
    [cooldownEndsAt, startCooldown],
  );

  return (
    <div className="flex min-h-dvh items-center justify-center bg-base-100 p-6">
      <div className="w-full max-w-md">
        <div className="mockup-window border border-base-300 bg-base-100 shadow-lg">
          <div className="space-y-6 bg-white px-6 py-8">
            <div className="flex flex-col items-center gap-4">
              <Image src="/icon-512.webp" alt="Waffles & House logo" width={48} height={48} className="rounded-xl" />
              <h1 className="font-semibold text-2xl tracking-tight">Reset your password</h1>
              <p className="text-center text-base-content/60 text-sm">
                Enter your email and we&apos;ll send you a link to reset your password.
              </p>
            </div>

            {sent ? (
              <div role="alert" className="alert alert-success">
                <svg
                  aria-hidden="true"
                  xmlns="http://www.w3.org/2000/svg"
                  className="size-6 shrink-0 stroke-current"
                  fill="none"
                  viewBox="0 0 24 24"
                >
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12l2 2 4-4" />
                </svg>
                <span>Check your email for a password reset link.</span>
              </div>
            ) : (
              <form action={handleSubmit} className="flex flex-col gap-3">
                <input
                  name="email"
                  type="email"
                  placeholder="you@example.com"
                  required
                  autoComplete="email"
                  className="input border border-base-300 bg-white"
                />
                <SubmitButton cooldownSeconds={cooldownSeconds} />
              </form>
            )}

            {error && (
              <div role="alert" className="alert alert-error">
                <span>{error}</span>
              </div>
            )}

            <div className="text-center">
              <Link href="/login" className="link link-hover text-sm">
                Back to sign in
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
