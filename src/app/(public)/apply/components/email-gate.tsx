"use client";

import { useState } from "react";

import { Mail } from "lucide-react";

import { sendMagicLink } from "../actions";

export function EmailGate() {
  const [email, setEmail] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [marketingOptIn, setMarketingOptIn] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setIsLoading(true);
    setError(null);

    const result = await sendMagicLink(email, marketingOptIn);

    if (result.error) {
      setError(result.error);
      setIsLoading(false);
    } else {
      setSent(true);
      setIsLoading(false);
    }
  }

  if (sent) {
    return (
      <div className="space-y-4 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-primary/10">
          <Mail className="h-6 w-6 text-primary" />
        </div>
        <div>
          <h3 className="font-semibold text-lg">Check Your Email</h3>
          <p className="text-base-content/60 text-sm">We sent a magic link to {email}</p>
        </div>
        <div className="space-y-2 text-base-content/60 text-sm">
          <p>Click the link in the email to continue your application. The link expires in 1 hour.</p>
          <p>
            Didn&apos;t receive it?{" "}
            <button
              type="button"
              className="text-primary underline hover:no-underline"
              onClick={() => {
                setSent(false);
                setEmail("");
              }}
            >
              Try again
            </button>
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <h3 className="font-semibold text-lg">Let&apos;s Get Started</h3>
        <p className="text-base-content/60 text-sm">Enter your email to begin or continue your application</p>
      </div>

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
          <span className="text-base-content/80 text-sm">
            Send me updates about Waffles & House events and community news
          </span>
        </label>

        <button
          type="submit"
          className="btn w-full border-none bg-primary text-primary-foreground hover:bg-primary/90"
          disabled={isLoading || !email}
        >
          {isLoading ? (
            <>
              <span className="loading loading-spinner loading-sm" />
              Sending...
            </>
          ) : (
            "Continue with Email"
          )}
        </button>

        <p className="text-center text-base-content/60 text-xs">
          We&apos;ll send you a secure link to access your application. No password needed.
        </p>
      </form>
    </div>
  );
}
