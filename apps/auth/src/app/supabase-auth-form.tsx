"use client";

import { type FormEvent, useEffect, useMemo, useState } from "react";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { Button } from "@playaos/ui-kit";

import { createBrowserSupabaseClient } from "@/lib/supabase/browser";

interface SupabaseAuthFormProps {
  title: string;
  signUpTitle: string;
  defaultView: "sign-in" | "sign-up";
  signInHref: string;
  signUpHref: string;
  completePath: string;
  emailRedirectToPath?: string;
  ssoCallbackPath: string;
  beforeCompleteRedirect?: () => void;
  appleEnabled?: boolean;
  googleEnabled?: boolean;
}

type View = "sign-in" | "sign-up";

function appendCurrentSearch(path: string): string {
  if (typeof window === "undefined" || !window.location.search) return path;
  return `${path}${path.includes("?") ? "&" : "?"}${window.location.search.slice(1)}`;
}

export function SupabaseAuthForm({
  title,
  signUpTitle,
  defaultView,
  signInHref,
  signUpHref,
  completePath,
  emailRedirectToPath,
  ssoCallbackPath,
  beforeCompleteRedirect,
  appleEnabled = true,
  googleEnabled = false,
}: SupabaseAuthFormProps) {
  const router = useRouter();
  const supabase = useMemo(() => createBrowserSupabaseClient(), []);
  const [view, setView] = useState<View>(defaultView);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (cancelled) return;
      if (sessionError) {
        // biome-ignore lint/suspicious/noConsole: client-side observability
        console.error("[auth-app]", "Supabase session check failed", sessionError);
        return;
      }
      if (data.session) {
        beforeCompleteRedirect?.();
        router.replace(appendCurrentSearch(completePath));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [beforeCompleteRedirect, completePath, router, supabase]);

  async function submitSignIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setIsSubmitting(true);
    const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
    setIsSubmitting(false);
    if (signInError) {
      setError(signInError.message);
      return;
    }
    beforeCompleteRedirect?.();
    router.push(appendCurrentSearch(completePath));
  }

  async function submitSignUp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setIsSubmitting(true);
    const redirectTo = `${window.location.origin}${emailRedirectToPath ?? completePath}`;
    const { data, error: signUpError } = await supabase.auth.signUp({
      email,
      password,
      options: { emailRedirectTo: redirectTo },
    });
    setIsSubmitting(false);
    if (signUpError) {
      setError(signUpError.message);
      return;
    }
    if (data.session) {
      beforeCompleteRedirect?.();
      router.push(appendCurrentSearch(completePath));
      return;
    }
    setNotice("Check your email to finish creating your account.");
  }

  async function signInWithProvider(provider: "apple" | "google") {
    setError(null);
    setNotice(null);
    setIsSubmitting(true);
    beforeCompleteRedirect?.();
    const { error: oauthError } = await supabase.auth.signInWithOAuth({
      provider,
      options: { redirectTo: `${window.location.origin}${appendCurrentSearch(ssoCallbackPath)}` },
    });
    setIsSubmitting(false);
    if (oauthError) setError(oauthError.message);
  }

  const isSignUp = view === "sign-up";

  return (
    <div className="card mx-auto mt-12 w-full max-w-md bg-base-100 shadow-xl">
      <div className="card-body gap-5">
        <div>
          <h1 className="card-title text-2xl">{isSignUp ? signUpTitle : title}</h1>
          <p className="mt-1 text-base-content/60 text-sm">
            {isSignUp ? "Create your PlayaOS account." : "Use your PlayaOS account to continue."}
          </p>
        </div>

        {error ? <div className="alert alert-error text-sm">{error}</div> : null}
        {notice ? <div className="alert alert-info text-sm">{notice}</div> : null}

        <form className="flex flex-col gap-4" onSubmit={isSignUp ? submitSignUp : submitSignIn}>
          <fieldset className="fieldset">
            <label className="fieldset-legend" htmlFor="email">
              Email
            </label>
            <input
              id="email"
              className="input w-full"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
          </fieldset>

          <fieldset className="fieldset">
            <label className="fieldset-legend" htmlFor="password">
              Password
            </label>
            <input
              id="password"
              className="input w-full"
              type="password"
              autoComplete={isSignUp ? "new-password" : "current-password"}
              minLength={8}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
          </fieldset>

          <Button type="submit" variant="primary" className="w-full" disabled={isSubmitting}>
            {isSubmitting ? <span className="loading loading-spinner loading-sm" /> : null}
            {isSignUp ? "Create account" : "Sign in"}
          </Button>
        </form>

        {appleEnabled || googleEnabled ? (
          <>
            <div className="divider my-0 text-xs">or</div>
            <div className="grid gap-2">
              {appleEnabled ? (
                <Button variant="outline" className="w-full" onClick={() => signInWithProvider("apple")}>
                  Continue with Apple
                </Button>
              ) : null}
              {googleEnabled ? (
                <Button variant="outline" className="w-full" onClick={() => signInWithProvider("google")}>
                  Continue with Google
                </Button>
              ) : null}
            </div>
          </>
        ) : null}

        <div className="text-center text-sm">
          {isSignUp ? (
            <Link
              className="link"
              href={signInHref}
              onClick={(event) => {
                if (signInHref === "#") {
                  event.preventDefault();
                  setView("sign-in");
                }
              }}
            >
              Already have an account? Sign in
            </Link>
          ) : (
            <Link
              className="link"
              href={signUpHref}
              onClick={(event) => {
                if (signUpHref === "#") {
                  event.preventDefault();
                  setView("sign-up");
                }
              }}
            >
              Need an account? Sign up
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
