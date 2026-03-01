"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";

import { KeyRound } from "lucide-react";

import type { VerifyContent } from "@/lib/sanity/verify";

import { resendOtp, verifyLoginOtp } from "./actions";

interface VerifyFormProps {
  content: VerifyContent;
  logoSrc?: string;
}

export default function VerifyForm({ content, logoSrc }: VerifyFormProps) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const email = searchParams.get("email") || "";

  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);
  const [resent, setResent] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // Auto-focus the input on mount
  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const handleVerify = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      if (!code || code.length !== 6) {
        setError(content.code_error);
        return;
      }

      setVerifying(true);
      setError(null);

      const result = await verifyLoginOtp(email, code);

      if (result?.redirectTo) {
        router.push(result.redirectTo);
        return;
      }

      setVerifying(false);
      if (result?.error) {
        setError(result.error);
        setCode("");
        inputRef.current?.focus();
      }
    },
    [code, email, router.push, content.code_error],
  );

  async function handleResend() {
    setResending(true);
    setError(null);
    setResent(false);

    const result = await resendOtp(email);

    setResending(false);
    if (result?.error) {
      setError(result.error);
    } else {
      setResent(true);
      setCode("");
      inputRef.current?.focus();
      // Clear "resent" message after a few seconds
      setTimeout(() => setResent(false), 4000);
    }
  }

  // If no email in query params, send them back to login
  if (!email) {
    router.replace("/login");
    return null;
  }

  // Render subtitle with {email} placeholder replaced
  const subtitleParts = content.subtitle.split("{email}");
  const subtitleContent =
    subtitleParts.length === 2 ? (
      <>
        {subtitleParts[0]}
        <strong className="text-base-content">{email}</strong>
        {subtitleParts[1]}
      </>
    ) : (
      content.subtitle
    );

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-base-200 p-6">
      {/* Logo */}
      <div className="mb-8">
        <Image src={logoSrc ?? "/logo-nav.png"} alt="Camp logo" width={160} height={160} className="rounded-xl" />
      </div>

      {/* Card */}
      <div className="w-full max-w-md">
        <div className="mockup-window border border-base-300 bg-base-100 shadow-lg">
          <div className="space-y-6 bg-white px-6 py-8 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-primary/10">
              <KeyRound className="h-6 w-6 text-primary" />
            </div>

            <div>
              <h1 className="font-semibold text-2xl text-base-content">{content.title}</h1>
              <p className="mt-2 text-base-content/60 text-sm">{subtitleContent}</p>
            </div>

            <form onSubmit={handleVerify} className="space-y-4">
              <fieldset className="fieldset">
                <label htmlFor="otp-input" className="fieldset-legend text-sm">
                  {content.input_label}
                </label>
                <input
                  ref={inputRef}
                  id="otp-input"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  autoComplete="one-time-code"
                  maxLength={6}
                  placeholder="000000"
                  value={code}
                  onChange={(e) => {
                    const val = e.target.value.replace(/\D/g, "");
                    setCode(val);
                    setError(null);
                  }}
                  className="input input-bordered w-full text-center font-mono text-2xl tracking-[0.5em]"
                  disabled={verifying}
                />
              </fieldset>

              {error && (
                <div role="alert" className="alert alert-error text-sm">
                  <svg
                    aria-hidden="true"
                    xmlns="http://www.w3.org/2000/svg"
                    className="size-5 shrink-0 stroke-current"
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

              {resent && (
                <div role="alert" className="alert alert-success text-sm">
                  <span>{content.resent_message}</span>
                </div>
              )}

              <button type="submit" className="btn btn-primary w-full" disabled={verifying || code.length !== 6}>
                {verifying ? <span className="loading loading-spinner loading-sm" /> : null}
                {verifying ? content.verifying_button : content.verify_button}
              </button>
            </form>

            <div className="divider text-base-content/60 text-xs before:bg-base-300 after:bg-base-300" />

            <div className="text-base-content/60 text-sm">
              <p>
                {content.no_code_text}{" "}
                <button type="button" className="link link-primary" onClick={handleResend} disabled={resending}>
                  {resending ? content.resending_button : content.resend_button}
                </button>
              </p>
              <p className="mt-2">
                <a href="/login" className="link link-primary">
                  {content.back_link_text}
                </a>
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
