"use client";

import { useState } from "react";

import { useSignIn } from "@clerk/nextjs";

function GoogleIcon() {
  return (
    <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z"
        fill="#4285F4"
      />
      <path
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
        fill="#34A853"
      />
      <path
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
        fill="#FBBC05"
      />
      <path
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
        fill="#EA4335"
      />
    </svg>
  );
}

function AppleIcon() {
  return (
    <svg className="h-5 w-5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M17.05 20.28c-.98.95-2.05.8-3.08.35-1.09-.46-2.09-.48-3.24 0-1.44.62-2.2.44-3.06-.35C2.79 15.25 3.51 7.7 9.05 7.42c1.42.07 2.41.74 3.24.8 1.23-.24 2.41-.93 3.72-.84 1.58.13 2.77.74 3.55 1.9-3.28 1.98-2.74 6.33.55 7.57-.57 1.57-1.31 3.12-3.06 3.43zM12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.29 2.58-2.34 4.5-3.74 4.25z" />
    </svg>
  );
}

type Provider = "oauth_google" | "oauth_apple";

interface SSOButtonProps {
  provider: Provider;
  label: string;
  icon: React.ReactNode;
  loading: boolean;
  disabled: boolean;
  onClick: (provider: Provider) => void;
}

function SSOButton({ provider, label, icon, loading, disabled, onClick }: SSOButtonProps) {
  return (
    <button
      type="button"
      className="btn btn-outline w-full gap-2"
      onClick={() => onClick(provider)}
      disabled={disabled}
    >
      {loading ? <span className="loading loading-spinner loading-sm" /> : icon}
      {label}
    </button>
  );
}

export function LoginForm() {
  const { signIn } = useSignIn();
  const [loadingProvider, setLoadingProvider] = useState<Provider | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleSSO = async (provider: Provider) => {
    if (!signIn) return;

    setLoadingProvider(provider);
    setError(null);

    try {
      const { error: oauthError } = await signIn.sso({
        strategy: provider,
        redirectUrl: "/login/sso-callback",
        redirectCallbackUrl: "/",
      });
      if (oauthError) {
        setError("Failed to start sign-in. Please try again.");
        setLoadingProvider(null);
      }
      // On success, sso() triggers a redirect — keep loadingProvider set until navigation completes
    } catch {
      setError("Failed to start sign-in. Please try again.");
      setLoadingProvider(null);
    }
  };

  const notReady = !signIn;

  return (
    <>
      {error && (
        <div role="alert" className="alert alert-error mt-4">
          <span>{error}</span>
        </div>
      )}

      <div className="divider">or</div>

      <div className="space-y-2">
        <SSOButton
          provider="oauth_google"
          label="Continue with Google"
          icon={<GoogleIcon />}
          loading={loadingProvider === "oauth_google"}
          disabled={notReady || loadingProvider === "oauth_google"}
          onClick={handleSSO}
        />
        <SSOButton
          provider="oauth_apple"
          label="Continue with Apple"
          icon={<AppleIcon />}
          loading={loadingProvider === "oauth_apple"}
          disabled={notReady || loadingProvider === "oauth_apple"}
          onClick={handleSSO}
        />
      </div>
    </>
  );
}
