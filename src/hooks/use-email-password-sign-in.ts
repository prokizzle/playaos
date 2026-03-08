"use client";

import { useCallback, useState } from "react";

import { useRouter } from "next/navigation";

import { useSignIn } from "@clerk/nextjs";

import { logError } from "@/lib/errors/logger";

type SignInStatus = "idle" | "loading" | "verifying_trust" | "success" | "error";

interface UseEmailPasswordSignInOptions {
  redirectUrl: string;
  ssoCallbackUrl: string;
}

interface UseEmailPasswordSignInReturn {
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signInWithOAuth: (provider: "oauth_google" | "oauth_apple") => Promise<void>;
  verifyClientTrust: (code: string) => Promise<void>;
  resendClientTrustCode: () => Promise<void>;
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

  const finalize = useCallback(
    async (action: string) => {
      if (!signIn) return;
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
        logError(new Error(finalizeError.longMessage ?? finalizeError.message), { action });
        setLocalStatus("error");
        setLocalError(finalizeError.longMessage ?? finalizeError.message);
        return;
      }

      setLocalStatus("success");
    },
    [signIn, router, redirectUrl],
  );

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

        if (signIn.status === "needs_client_trust") {
          const { error: sendError } = await signIn.emailCode.sendCode();
          if (sendError) {
            logError(new Error(sendError.longMessage ?? sendError.message), {
              action: "signInWithEmail/sendClientTrustCode",
            });
            setLocalStatus("error");
            setLocalError(sendError.longMessage ?? sendError.message);
            return;
          }
          setLocalStatus("verifying_trust");
          return;
        }

        if (signIn.status === "complete") {
          await finalize("signInWithEmail/finalize");
          return;
        }

        if (signIn.status === "needs_second_factor") {
          setLocalStatus("error");
          setLocalError("Multi-factor authentication is required. Please contact your administrator.");
          return;
        }

        logError(new Error(`Unexpected sign-in status after password: ${signIn.status}`), {
          action: "signInWithEmail",
        });
        setLocalStatus("error");
        setLocalError("An unexpected error occurred. Please try again.");
      } catch (err) {
        logError(err instanceof Error ? err : new Error(String(err)), {
          action: "signInWithEmail",
        });
        setLocalStatus("error");
        setLocalError("An unexpected error occurred. Please try again.");
      }
    },
    [signIn, finalize],
  );

  const verifyClientTrust = useCallback(
    async (code: string) => {
      if (!signIn) return;

      setLocalStatus("loading");
      setLocalError(null);

      try {
        const { error: verifyError } = await signIn.emailCode.verifyCode({ code });

        if (verifyError) {
          logError(new Error(verifyError.longMessage ?? verifyError.message), {
            action: "verifyClientTrust",
          });
          setLocalStatus("verifying_trust");
          setLocalError(verifyError.longMessage ?? verifyError.message);
          return;
        }

        if (signIn.status === "complete") {
          await finalize("verifyClientTrust/finalize");
          return;
        }

        logError(new Error(`Unexpected sign-in status after client trust verify: ${signIn.status}`), {
          action: "verifyClientTrust",
        });
        setLocalStatus("verifying_trust");
        setLocalError("Verification failed. Please try again.");
      } catch (err) {
        logError(err instanceof Error ? err : new Error(String(err)), {
          action: "verifyClientTrust",
        });
        setLocalStatus("verifying_trust");
        setLocalError("An unexpected error occurred. Please try again.");
      }
    },
    [signIn, finalize],
  );

  const resendClientTrustCode = useCallback(async () => {
    if (!signIn) return;
    setLocalError(null);
    try {
      const { error: sendError } = await signIn.emailCode.sendCode();
      if (sendError) {
        logError(new Error(sendError.longMessage ?? sendError.message), {
          action: "resendClientTrustCode",
        });
        setLocalError(sendError.longMessage ?? sendError.message);
      }
    } catch (err) {
      logError(err instanceof Error ? err : new Error(String(err)), {
        action: "resendClientTrustCode",
      });
      setLocalError("Failed to resend code. Please try again.");
    }
  }, [signIn]);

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

  return { signInWithEmail, signInWithOAuth, verifyClientTrust, resendClientTrustCode, status, error };
}
