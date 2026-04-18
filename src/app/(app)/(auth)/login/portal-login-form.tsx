"use client";

import { type FormEvent, useEffect, useState } from "react";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { useAuth } from "@clerk/nextjs";

import { GoogleIcon } from "@/components/icons/google-icon";
import { useEmailPasswordSignIn } from "@/hooks/use-email-password-sign-in";

interface PortalLoginFormProps {
  orgName: string;
  googleEnabled: boolean;
  appleEnabled: boolean;
}

export function PortalLoginForm({ orgName, googleEnabled, appleEnabled }: PortalLoginFormProps) {
  const { isSignedIn } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");

  const { signInWithEmail, signInWithOAuth, verifyClientTrust, resendClientTrustCode, status, error } =
    useEmailPasswordSignIn({
      redirectUrl: "/dashboard",
      ssoCallbackUrl: "/login/sso-callback",
    });

  useEffect(() => {
    if (isSignedIn) {
      router.push("/dashboard");
    }
  }, [isSignedIn, router]);

  const isLoading = status === "loading" || isSignedIn;
  const isVerifyingTrust = status === "verifying_trust";

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await signInWithEmail(email, password);
  };

  const handleVerifyTrust = async (e: FormEvent) => {
    e.preventDefault();
    await verifyClientTrust(code);
  };

  // Device verification step (client trust)
  if (isVerifyingTrust) {
    return (
      <div className="card w-full max-w-md bg-base-100 shadow-xl">
        <div className="card-body">
          <h1 className="mb-2 text-center font-bold text-2xl">Check your email</h1>
          <p className="mb-4 text-center text-base-content/60 text-sm">
            We sent a verification code to <strong>{email}</strong> to confirm it&apos;s you.
          </p>

          {error && (
            <div className="alert alert-error mb-4">
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleVerifyTrust}>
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

          <button
            type="button"
            className="btn btn-ghost btn-sm mt-2"
            onClick={resendClientTrustCode}
            disabled={isLoading}
          >
            Resend code
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="card w-full max-w-md bg-base-100 shadow-xl">
      <div className="card-body">
        <h1 className="mb-4 text-center font-bold text-2xl">Sign in to {orgName}</h1>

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
              placeholder="Enter your password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              disabled={isLoading}
            />
          </fieldset>

          <button type="submit" className="btn btn-primary btn-block" disabled={isLoading}>
            {isLoading ? <span className="loading loading-spinner" /> : "Sign in"}
          </button>
        </form>

        {(googleEnabled || appleEnabled) && (
          <>
            <div className="divider">or</div>

            {googleEnabled && (
              <button
                type="button"
                className="btn btn-outline btn-block mb-2 gap-2"
                onClick={() => signInWithOAuth("oauth_google")}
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
                onClick={() => signInWithOAuth("oauth_apple")}
                disabled={isLoading}
              >
                Continue with Apple
              </button>
            )}
          </>
        )}

        <p className="mt-4 text-center text-base-content/60 text-sm">
          Don&apos;t have an account?{" "}
          <Link href="/apply" className="link link-primary">
            Apply to join
          </Link>
        </p>
      </div>
    </div>
  );
}
