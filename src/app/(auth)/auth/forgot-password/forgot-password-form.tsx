"use client";

import { useState } from "react";

import Image from "next/image";
import Link from "next/link";

import { useFormStatus } from "react-dom";

import { forgotPassword } from "@/app/(auth)/login/password-actions";
import { logError } from "@/lib/errors/logger";

function SubmitButton() {
  const { pending } = useFormStatus();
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

interface ForgotPasswordFormProps {
  logoSrc?: string;
}

export function ForgotPasswordForm({ logoSrc }: ForgotPasswordFormProps) {
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  async function handleSubmit(formData: FormData) {
    try {
      setError(null);
      const result = await forgotPassword(formData);
      if (result?.error) {
        setError(result.error);
        return;
      }
      setSent(true);
    } catch (err) {
      logError(err, { action: "forgotPassword" });
      setError(err instanceof Error ? err.message : "An unexpected error occurred");
    }
  }

  return (
    <div className="flex min-h-dvh items-center justify-center bg-base-100 p-6">
      <div className="w-full max-w-md">
        <div className="mockup-window border border-base-300 bg-base-100 shadow-lg">
          <div className="space-y-6 bg-white px-6 py-8">
            <div className="flex flex-col items-center gap-4">
              <Image src={logoSrc ?? "/logo-nav.png"} alt="Camp logo" width={48} height={48} className="rounded-xl" />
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
                <SubmitButton />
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
