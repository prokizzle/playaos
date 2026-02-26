"use client";

import { useState } from "react";

import { type SbBlokData, storyblokEditable } from "@storyblok/react";
import { Mail } from "lucide-react";

import { APPLY_SIGNUP_DEFAULTS, type ApplySignupBlok, blokText } from "@/lib/storyblok/apply-signup";

import { sendMagicLink } from "../actions";

export function SignupEmailForm({ blok }: { blok: ApplySignupBlok }) {
  const [email, setEmail] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [marketingOptIn, setMarketingOptIn] = useState(false);

  const d = APPLY_SIGNUP_DEFAULTS.email_form;
  const title = blokText(blok, "title", d.title);
  const subtitle = blokText(blok, "subtitle", d.subtitle);
  const buttonText = blokText(blok, "button_text", d.button_text);
  const optInText = blokText(blok, "opt_in_text", d.opt_in_text);
  const footerText = blokText(blok, "footer_text", d.footer_text);
  const successTitle = blokText(blok, "success_title", d.success_title);
  const successBody = blokText(blok, "success_body", d.success_body);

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
      <div className="space-y-4 text-center" {...storyblokEditable(blok as SbBlokData)}>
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
    <div className="space-y-4" {...storyblokEditable(blok as SbBlokData)}>
      <div>
        <h3 className="font-semibold text-lg">{title}</h3>
        <p className="text-base-content/60 text-sm">{subtitle}</p>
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
          <span className="text-base-content/80 text-sm">{optInText}</span>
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
            buttonText
          )}
        </button>

        <p className="text-center text-base-content/60 text-xs">{footerText}</p>
      </form>
    </div>
  );
}
