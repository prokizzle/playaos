"use client";

import { useCallback, useState } from "react";

import { useRouter } from "next/navigation";

import { useSignIn } from "@clerk/nextjs";

import { logError } from "@/lib/errors/logger";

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

function extractClerkError(errors: ReturnType<typeof useSignIn>["errors"]): string | null {
  return (
    errors?.global?.[0]?.longMessage ??
    errors?.global?.[0]?.message ??
    errors?.fields?.password?.longMessage ??
    errors?.fields?.password?.message ??
    errors?.fields?.identifier?.longMessage ??
    errors?.fields?.identifier?.message ??
    null
  );
}

function navigateTo(url: string, router: ReturnType<typeof useRouter>) {
  if (url.startsWith("http")) {
    window.location.href = url;
  } else {
    router.push(url);
  }
}

export function useEmailPasswordSignIn({
  redirectUrl,
  ssoCallbackUrl,
}: UseEmailPasswordSignInOptions): UseEmailPasswordSignInReturn {
  const { signIn, errors, fetchStatus } = useSignIn();
  const router = useRouter();
  const [localError, setLocalError] = useState<string | null>(null);
  const [localStatus, setLocalStatus] = useState<SignInStatus>("idle");

  // Prefer Clerk's reactive field errors over local state for password/identifier messages
  const clerkError = extractClerkError(errors);
  const error = clerkError ?? localError;

  function deriveStatus(): SignInStatus {
    if (fetchStatus === "fetching") return "loading";
    if (localStatus !== "idle") return localStatus;
    if (clerkError) return "error";
    return "idle";
  }

  const status = deriveStatus();

  const signInWithEmail = useCallback(
    async (email: string, password: string) => {
      if (!signIn) return;

      setLocalStatus("loading");
      setLocalError(null);

      try {
        const { error: passwordError } = await signIn.password({
          identifier: email,
          password,
        });

        if (passwordError) {
          logError(new Error(passwordError.longMessage ?? passwordError.message), {
            action: "signInWithEmail",
          });
          setLocalStatus("error");
          setLocalError(passwordError.longMessage ?? passwordError.message);
          return;
        }

        if (signIn.status === "needs_second_factor" || signIn.status === "needs_client_trust") {
          logError(new Error("MFA required but not yet supported in custom login flow"));
          setLocalStatus("error");
          setLocalError("Multi-factor authentication is required. Please contact your administrator.");
          return;
        }

        if (signIn.status === "complete") {
          const { error: finalizeError } = await signIn.finalize({
            navigate: ({ session, decorateUrl }) => {
              if (session?.currentTask) {
                navigateTo(decorateUrl(`/sign-in/tasks/${session.currentTask.key}`), router);
                return;
              }
              navigateTo(decorateUrl(redirectUrl), router);
            },
          });

          if (finalizeError) {
            logError(new Error(finalizeError.longMessage ?? finalizeError.message), {
              action: "signInWithEmail/finalize",
            });
            setLocalStatus("error");
            setLocalError(finalizeError.longMessage ?? finalizeError.message);
            return;
          }

          setLocalStatus("success");
        }
      } catch (err) {
        logError(err instanceof Error ? err : new Error(String(err)), {
          action: "signInWithEmail",
        });
        setLocalStatus("error");
        setLocalError("An unexpected error occurred. Please try again.");
      }
    },
    [signIn, router, redirectUrl],
  );

  const signInWithOAuth = useCallback(
    async (provider: "oauth_google" | "oauth_apple") => {
      if (!signIn) return;

      setLocalStatus("loading");
      setLocalError(null);

      try {
        const { error: oauthError } = await signIn.sso({
          strategy: provider,
          redirectUrl,
          redirectCallbackUrl: ssoCallbackUrl,
        });

        if (oauthError) {
          logError(new Error(oauthError.longMessage ?? oauthError.message), {
            action: "signInWithOAuth",
            extra: { provider },
          });
          setLocalStatus("error");
          setLocalError(oauthError.longMessage ?? oauthError.message);
        }
        // SSO handles redirect itself — no navigation needed on success
      } catch (err) {
        logError(err instanceof Error ? err : new Error(String(err)), {
          action: "signInWithOAuth",
          extra: { provider },
        });
        setLocalStatus("error");
        setLocalError("An unexpected error occurred. Please try again.");
      }
    },
    [signIn, ssoCallbackUrl, redirectUrl],
  );

  return { signInWithEmail, signInWithOAuth, status, error };
}
