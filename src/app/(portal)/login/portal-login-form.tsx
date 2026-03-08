"use client";

import { type FormEvent, useState } from "react";

import { useRouter } from "next/navigation";

import { useAuth } from "@clerk/nextjs";

import { useEmailPasswordSignIn } from "@/hooks/use-email-password-sign-in";

interface PortalLoginFormProps {
  orgName: string;
  authSettings: {
    googleEnabled: boolean;
    appleEnabled: boolean;
  };
}

export function PortalLoginForm({ orgName, authSettings }: PortalLoginFormProps) {
  const { isSignedIn } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const { signInWithEmail, signInWithOAuth, status, error } = useEmailPasswordSignIn({
    redirectUrl: "/dashboard",
    ssoCallbackUrl: "/login/sso-callback",
  });

  if (isSignedIn) {
    router.push("/dashboard");
    return null;
  }

  const isLoading = status === "loading";
  const hasOAuth = authSettings.googleEnabled || authSettings.appleEnabled;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await signInWithEmail(email, password);
  };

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

        {hasOAuth && <div className="divider">or</div>}

        {authSettings.googleEnabled && (
          <button
            type="button"
            className="btn btn-outline btn-block mb-2"
            onClick={() => signInWithOAuth("oauth_google")}
            disabled={isLoading}
          >
            Continue with Google
          </button>
        )}

        {authSettings.appleEnabled && (
          <button
            type="button"
            className="btn btn-outline btn-block"
            onClick={() => signInWithOAuth("oauth_apple")}
            disabled={isLoading}
          >
            Continue with Apple
          </button>
        )}
      </div>
    </div>
  );
}
