"use client";

import { useEffect, useState } from "react";

import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";

import { useFormStatus } from "react-dom";
import { siApple, siGoogle } from "simple-icons";

import { SimpleIcon } from "@/components/simple-icon";
import {
  AUTH_REDIRECT_COOKIE_MAX_AGE,
  AUTH_REDIRECT_COOKIE_NAME,
  getAuthCallbackUrl,
  REDIRECT_QUERY_PARAM,
} from "@/lib/contracts/login-redirect";
import { logError, logWarning } from "@/lib/errors/logger";
import type { AuthSignInSettings } from "@/lib/settings/auth-sign-in";
import type { LoginContent } from "@/lib/sanity/login";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

import { signInWithMagicLink } from "./actions";
import { signInWithPassword } from "./password-actions";

type EmailMode = "magic-link" | "password";

function SubmitButton({ label, sendingLabel }: { label: string; sendingLabel: string }) {
  const { pending } = useFormStatus();

  return (
    <button
      type="submit"
      className="btn border-none bg-primary text-primary-content hover:bg-primary/90"
      disabled={pending}
    >
      {pending ? <span className="loading loading-spinner loading-sm" /> : null}
      {pending ? sendingLabel : label}
    </button>
  );
}

function BrandPanel({ content }: { content: LoginContent }) {
  return (
    <div className="flex flex-col items-center justify-center p-8 text-center lg:p-12">
      <div className="space-y-6">
        <div className="flex flex-col items-center gap-4">
          <Image src="/icon-512.webp" alt="Camp logo" width={80} height={80} className="rounded-xl" />
          <span className="font-bold text-4xl tracking-tight">{content.brand_title}</span>
        </div>
        <div className="space-y-2">
          <h1 className="font-light text-2xl sm:text-3xl lg:text-4xl">{content.brand_heading}</h1>
          <p className="text-lg opacity-80 lg:text-xl">{content.brand_subtitle}</p>
        </div>
      </div>
    </div>
  );
}

const THEMES = [
  "light",
  "dark",
  "cupcake",
  "bumblebee",
  "emerald",
  "corporate",
  "synthwave",
  "retro",
  "cyberpunk",
  "valentine",
  "halloween",
  "garden",
  "forest",
  "aqua",
  "lofi",
  "pastel",
  "fantasy",
  "wireframe",
  "black",
  "luxury",
  "dracula",
  "cmyk",
  "autumn",
  "business",
  "acid",
  "lemonade",
  "night",
  "coffee",
  "winter",
  "dim",
  "nord",
  "sunset",
];

interface LoginPageContentProps {
  content: LoginContent;
  authSignIn: AuthSignInSettings;
}

export function LoginPageContent({ content, authSignIn }: LoginPageContentProps) {
  const [error, setError] = useState<string | null>(null);
  const [emailMode, setEmailMode] = useState<EmailMode>("magic-link");
  const [googleLoading, setGoogleLoading] = useState(false);
  const [appleLoading, setAppleLoading] = useState(false);
  const [theme, setTheme] = useState("light");
  const router = useRouter();
  const searchParams = useSearchParams();

  // Clear stale Supabase auth cookies on login page
  // (e.g., after switching to a custom Supabase domain, old refresh tokens are invalid)
  useEffect(() => {
    document.cookie.split(";").forEach((c) => {
      const name = c.trim().split("=")[0];
      if (name.startsWith("sb-")) {
        // biome-ignore lint/suspicious/noDocumentCookie: clearing stale auth cookies
        document.cookie = `${name}=; path=/; max-age=0`;
        // biome-ignore lint/suspicious/noDocumentCookie: clearing cross-subdomain auth cookies
        document.cookie = `${name}=; path=/; max-age=0; domain=.wafflecamp.com`;
      }
    });
  }, []);

  // Store redirect URL in cookie for cross-app auth (e.g., camp-list -> waffles-admin -> camp-list)
  useEffect(() => {
    const redirectUrl = searchParams.get(REDIRECT_QUERY_PARAM);
    if (redirectUrl) {
      // biome-ignore lint/suspicious/noDocumentCookie: storing cross-app auth redirect URL
      document.cookie = `${AUTH_REDIRECT_COOKIE_NAME}=${encodeURIComponent(redirectUrl)}; path=/; max-age=${AUTH_REDIRECT_COOKIE_MAX_AGE}; SameSite=Lax`;
    }
  }, [searchParams]);

  async function handleGoogleSignIn() {
    try {
      setError(null);
      setGoogleLoading(true);
      const supabase = createClient();
      const origin = process.env.NEXT_PUBLIC_APP_URL ?? window.location.origin;
      const redirectTo = getAuthCallbackUrl(origin);
      logWarning("OAuth redirect debug", {
        action: "googleSignIn",
        extra: { origin, redirectTo },
      });
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo,
        },
      });
      if (error) {
        logError(error, { action: "googleSignIn" });
        setError(error.message);
        setGoogleLoading(false);
      }
    } catch (err) {
      logError(err, { action: "googleSignIn" });
      setError(err instanceof Error ? err.message : "Failed to sign in with Google");
      setGoogleLoading(false);
    }
  }

  async function handleAppleSignIn() {
    try {
      setError(null);
      setAppleLoading(true);
      const supabase = createClient();
      const origin = process.env.NEXT_PUBLIC_APP_URL ?? window.location.origin;
      const redirectTo = getAuthCallbackUrl(origin);
      logWarning("OAuth redirect debug", {
        action: "appleSignIn",
        extra: { origin, redirectTo },
      });
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "apple",
        options: {
          redirectTo,
        },
      });
      if (error) {
        logError(error, { action: "appleSignIn" });
        setError(error.message);
        setAppleLoading(false);
      }
    } catch (err) {
      logError(err, { action: "appleSignIn" });
      setError(err instanceof Error ? err.message : "Failed to sign in with Apple");
      setAppleLoading(false);
    }
  }

  async function handleMagicLink(formData: FormData) {
    try {
      setError(null);
      const result = await signInWithMagicLink(formData);
      if (result?.error) {
        setError(result.error);
        return;
      }
      const email = formData.get("email") as string;
      router.push(`/auth/verify?email=${encodeURIComponent(email)}`);
    } catch (err) {
      logError(err, { action: "magicLink" });
      setError(err instanceof Error ? err.message : "Failed to send code. Please try again.");
    }
  }

  async function handlePasswordSignIn(formData: FormData) {
    try {
      setError(null);
      const result = await signInWithPassword(formData);
      if (result?.error) {
        setError(result.error);
      }
      // On success, the server action redirects — no client-side handling needed
    } catch (err) {
      logError(err, { action: "passwordSignIn" });
      setError(err instanceof Error ? err.message : "Failed to sign in. Please try again.");
    }
  }

  return (
    <div className="flex min-h-dvh flex-col lg:flex-row" data-theme={theme}>
      {/* Left: brand panel with terracotta background */}
      <div
        className={cn(
          "flex shrink-0 flex-col justify-center bg-secondary text-secondary-content",
          "order-2 min-h-[120px] px-6 py-6 sm:min-h-[160px] sm:py-8",
          "lg:order-1 lg:min-h-0 lg:w-1/3 lg:px-12",
        )}
      >
        <BrandPanel content={content} />
      </div>

      {/* Right: sign-in options with yellow background */}
      <div
        className={cn(
          "flex flex-1 flex-col items-center justify-center bg-base-100 p-6 text-base-content sm:p-8",
          "lg:w-2/3 lg:px-12 lg:py-24",
        )}
      >
        <div className="w-full max-w-md">
          {/* Mobile-only brand line */}
          <div className="mb-6 text-center lg:hidden">
            <span className="font-bold text-xl tracking-tight">{content.brand_title}</span>
          </div>

          <div className="mockup-window border border-base-300 bg-base-100 shadow-lg">
            <div className="space-y-6 bg-white px-6 py-8">
              <div className="space-y-2 text-center">
                <h2 className="font-semibold text-2xl tracking-tight">{content.sign_in_title}</h2>
                <p className="text-base-content/60 text-sm">{content.sign_in_subtitle}</p>
              </div>

              <div className="space-y-4">
                {authSignIn.googleEnabled && (
                  <button
                    type="button"
                    className="btn w-full gap-2 border border-base-300 bg-white text-base-content hover:bg-gray-50"
                    onClick={handleGoogleSignIn}
                    disabled={googleLoading}
                  >
                    {googleLoading ? (
                      <span className="loading loading-spinner loading-sm" />
                    ) : (
                      <SimpleIcon icon={siGoogle} className="size-4" />
                    )}
                    {content.google_button_text}
                  </button>
                )}

                {authSignIn.appleEnabled && (
                  <>
                    <button
                      type="button"
                      className="btn w-full gap-2 border border-base-300 bg-white text-base-content hover:bg-gray-50"
                      onClick={handleAppleSignIn}
                      disabled={appleLoading}
                    >
                      {appleLoading ? (
                        <span className="loading loading-spinner loading-sm" />
                      ) : (
                        <SimpleIcon icon={siApple} className="size-4" />
                      )}
                      {content.apple_button_text}
                    </button>
                    {content.apple_note ? (
                      <p className="text-center text-base-content/60 text-xs">{content.apple_note}</p>
                    ) : null}
                  </>
                )}

                {(authSignIn.googleEnabled || authSignIn.appleEnabled) && (
                  <div className="divider text-base-content/60 text-xs uppercase before:bg-base-300 after:bg-base-300">
                    or
                  </div>
                )}

                {/* Email sign-in tabs */}
                <div role="tablist" className="tabs tabs-bordered">
                  <button
                    type="button"
                    role="tab"
                    className={cn("tab", emailMode === "magic-link" && "tab-active")}
                    onClick={() => {
                      setEmailMode("magic-link");
                      setError(null);
                    }}
                  >
                    {content.magic_link_legend}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    className={cn("tab", emailMode === "password" && "tab-active")}
                    onClick={() => {
                      setEmailMode("password");
                      setError(null);
                    }}
                  >
                    {content.password_legend}
                  </button>
                </div>

                {emailMode === "magic-link" ? (
                  <fieldset className="fieldset">
                    <p className="mb-2 text-base-content/60 text-xs">{content.magic_link_helper}</p>
                    <form action={handleMagicLink} className="flex flex-col gap-2 sm:flex-row">
                      <input
                        id="email"
                        name="email"
                        type="email"
                        placeholder="you@example.com"
                        required
                        autoComplete="email"
                        className="input border border-base-300 bg-white sm:flex-1"
                      />
                      <SubmitButton label={content.magic_link_button} sendingLabel={content.magic_link_sending} />
                    </form>
                  </fieldset>
                ) : (
                  <fieldset className="fieldset">
                    <form action={handlePasswordSignIn} className="flex flex-col gap-3">
                      <input
                        name="email"
                        type="email"
                        placeholder="you@example.com"
                        required
                        autoComplete="email"
                        className="input border border-base-300 bg-white"
                      />
                      <input
                        name="password"
                        type="password"
                        placeholder="Password"
                        required
                        autoComplete="current-password"
                        className="input border border-base-300 bg-white"
                      />
                      <div className="flex items-center justify-between">
                        <Link href="/auth/forgot-password" className="link link-hover text-xs">
                          {content.forgot_password_link}
                        </Link>
                        <SubmitButton label={content.password_button} sendingLabel={content.password_signing_in} />
                      </div>
                    </form>
                  </fieldset>
                )}
              </div>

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
            </div>
          </div>

          {/* Theme Switcher */}
          <div className="mt-6 flex items-center justify-center gap-2">
            <label htmlFor="theme-select" className="text-sm opacity-60">
              Theme:
            </label>
            <select
              id="theme-select"
              className="select select-bordered select-sm"
              value={theme}
              onChange={(e) => setTheme(e.target.value)}
            >
              {THEMES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>
    </div>
  );
}
