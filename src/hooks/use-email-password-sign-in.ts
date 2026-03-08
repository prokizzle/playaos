"use client";

import { useCallback, useState } from "react";

import { useRouter } from "next/navigation";

import { useSignIn } from "@clerk/nextjs";

type SignInStatus = "idle" | "loading" | "success" | "error";

interface UseEmailPasswordSignInOptions {
  redirectUrl: string;
  ssoCallbackUrl: string;
}

interface UseEmailPasswordSignInReturn {
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signInWithOAuth: (provider: "oauth_google" | "oauth_apple") => Promise<void>;
  status: SignInStatus;
  error: string | null;
}

export function useEmailPasswordSignIn({
  redirectUrl,
  ssoCallbackUrl,
}: UseEmailPasswordSignInOptions): UseEmailPasswordSignInReturn {
  const { signIn } = useSignIn();
  const router = useRouter();
  const [status, setStatus] = useState<SignInStatus>("idle");
  const [error, setError] = useState<string | null>(null);

  const signInWithEmail = useCallback(
    async (email: string, password: string) => {
      setStatus("loading");
      setError(null);

      try {
        // Step 1: Create sign-in attempt with the identifier
        const createResult = await signIn.create({ identifier: email });
        if (createResult.error) {
          setStatus("error");
          setError(createResult.error.longMessage ?? createResult.error.message);
          return;
        }

        // Step 2: Submit password
        const passwordResult = await signIn.password({ password });
        if (passwordResult.error) {
          setStatus("error");
          setError(passwordResult.error.longMessage ?? passwordResult.error.message);
          return;
        }

        // Step 3: Finalize — sets active session
        const finalizeResult = await signIn.finalize({
          navigate: () => {
            router.push(redirectUrl);
          },
        });
        if (finalizeResult.error) {
          setStatus("error");
          setError(finalizeResult.error.longMessage ?? finalizeResult.error.message);
          return;
        }

        setStatus("success");
      } catch {
        setStatus("error");
        setError("An unexpected error occurred. Please try again.");
      }
    },
    [signIn, router, redirectUrl],
  );

  const signInWithOAuth = useCallback(
    async (provider: "oauth_google" | "oauth_apple") => {
      setStatus("loading");
      setError(null);

      try {
        const result = await signIn.sso({
          strategy: provider,
          redirectUrl: redirectUrl,
          redirectCallbackUrl: ssoCallbackUrl,
        });
        if (result.error) {
          setStatus("error");
          setError(result.error.longMessage ?? result.error.message);
          return;
        }
        // SSO handles the redirect itself — no need to navigate manually
      } catch {
        setStatus("error");
        setError("An unexpected error occurred. Please try again.");
      }
    },
    [signIn, ssoCallbackUrl, redirectUrl],
  );

  return { signInWithEmail, signInWithOAuth, status, error };
}
