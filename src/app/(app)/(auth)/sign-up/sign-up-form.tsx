"use client";

import { type FormEvent, useEffect, useState } from "react";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { useAuth } from "@clerk/nextjs";

import { GoogleIcon } from "@/components/icons/google-icon";
import { useEmailPasswordSignUp } from "@/hooks/use-email-password-sign-up";

interface SignUpFormProps {
  googleEnabled: boolean;
  appleEnabled: boolean;
}

export function SignUpForm({ googleEnabled, appleEnabled }: SignUpFormProps) {
  const { isSignedIn } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");

  const { signUpWithEmail, signUpWithOAuth, verifyEmail, resendCode, status, error } = useEmailPasswordSignUp({
    redirectUrl: "/orgs/new",
    ssoCallbackUrl: "/login/sso-callback",
  });

  useEffect(() => {
    if (isSignedIn) {
      router.push("/orgs/new");
    }
  }, [isSignedIn, router]);

  const isLoading = status === "loading" || isSignedIn;
  const isVerifying = status === "verifying";
  const isWaitlisted = status === "waitlisted";

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await signUpWithEmail(email, password);
  };

  const handleVerify = async (e: FormEvent) => {
    e.preventDefault();
    await verifyEmail(code);
  };

  // Waitlist confirmation step
  if (isWaitlisted) {
    return (
      <div className="card w-full max-w-md bg-base-100 shadow-xl">
        <div className="card-body items-center text-center">
          <h1 className="mb-2 font-bold text-2xl">You&apos;re on the list!</h1>
          <p className="text-base-content/60 text-sm">
            Thanks for signing up. We&apos;ll email <strong>{email}</strong> when your account is ready.
          </p>
        </div>
      </div>
    );
  }

  // Verification code step
  const content = isVerifying ? (
    <div className="card w-full max-w-md bg-base-100 shadow-xl">
      <div className="card-body">
        <h1 className="mb-2 text-center font-bold text-2xl">Verify your email</h1>
        <p className="mb-4 text-center text-base-content/60 text-sm">
          We sent a verification code to <strong>{email}</strong>
        </p>

        {error && (
          <div className="alert alert-error mb-4">
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleVerify}>
          <fieldset className="fieldset mb-4">
            <label className="fieldset-legend" htmlFor="code">
              Verification code
            </label>
            <input
              id="code"
              type="text"
              className="input input-bordered w-full"
              placeholder="Enter 6-digit code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              required
              disabled={isLoading}
              autoComplete="one-time-code"
            />
          </fieldset>

          <button type="submit" className="btn btn-primary btn-block" disabled={isLoading}>
            {isLoading ? <span className="loading loading-spinner" /> : "Verify"}
          </button>
        </form>

        <button type="button" className="btn btn-ghost btn-sm mt-2" onClick={resendCode} disabled={isLoading}>
          Resend code
        </button>
      </div>
    </div>
  ) : (
    <div className="card w-full max-w-md bg-base-100 shadow-xl">
      <div className="card-body">
        <h1 className="mb-4 text-center font-bold text-2xl">Create your account</h1>

        {error && (
          <div className="alert alert-error mb-4">
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <fieldset className="fieldset mb-3">
            <label className="fieldset-legend" htmlFor="email">
              Email
            </label>
            <input
              id="email"
              type="email"
              className="input input-bordered w-full"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              disabled={isLoading}
            />
          </fieldset>

          <fieldset className="fieldset mb-4">
            <label className="fieldset-legend" htmlFor="password">
              Password
            </label>
            <input
              id="password"
              type="password"
              className="input input-bordered w-full"
              placeholder="Create a password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              disabled={isLoading}
            />
          </fieldset>

          <button type="submit" className="btn btn-primary btn-block" disabled={isLoading}>
            {isLoading ? <span className="loading loading-spinner" /> : "Create account"}
          </button>
        </form>

        {(googleEnabled || appleEnabled) && (
          <>
            <div className="divider">or</div>

            {googleEnabled && (
              <button
                type="button"
                className="btn btn-outline btn-block mb-2 gap-2"
                onClick={() => signUpWithOAuth("oauth_google")}
                disabled={isLoading}
              >
                <GoogleIcon />
                Continue with Google
              </button>
            )}

            {appleEnabled && (
              <button
                type="button"
                className="btn btn-outline btn-block"
                onClick={() => signUpWithOAuth("oauth_apple")}
                disabled={isLoading}
              >
                Continue with Apple
              </button>
            )}
          </>
        )}

        <p className="mt-4 text-center text-base-content/60 text-sm">
          Already have an account?{" "}
          <Link href="/login" className="link link-primary">
            Sign in
          </Link>
        </p>
      </div>
    </div>
  );

  return (
    <>
      {content}
      <div id="clerk-captcha" />
    </>
  );
}
