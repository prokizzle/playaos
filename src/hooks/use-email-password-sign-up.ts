"use client";

import { useCallback, useState } from "react";

import { useRouter } from "next/navigation";

import { useSignUp } from "@clerk/nextjs";

import { logError } from "@/lib/errors/logger";

type SignUpStatus = "idle" | "loading" | "verifying" | "waitlisted" | "success" | "error";

interface UseEmailPasswordSignUpOptions {
  redirectUrl: string;
  ssoCallbackUrl: string;
}

interface UseEmailPasswordSignUpReturn {
  signUpWithEmail: (email: string, password: string) => Promise<void>;
  signUpWithOAuth: (provider: "oauth_google" | "oauth_apple") => Promise<void>;
  verifyEmail: (code: string) => Promise<void>;
  resendCode: () => Promise<void>;
  status: SignUpStatus;
  error: string | null;
}

function extractClerkError(errors: ReturnType<typeof useSignUp>["errors"]): string | null {
  return (
    errors?.global?.[0]?.longMessage ??
    errors?.global?.[0]?.message ??
    errors?.fields?.password?.longMessage ??
    errors?.fields?.password?.message ??
    errors?.fields?.emailAddress?.longMessage ??
    errors?.fields?.emailAddress?.message ??
    errors?.fields?.code?.longMessage ??
    errors?.fields?.code?.message ??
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

export function useEmailPasswordSignUp({
  redirectUrl,
  ssoCallbackUrl,
}: UseEmailPasswordSignUpOptions): UseEmailPasswordSignUpReturn {
  const { signUp, errors, fetchStatus } = useSignUp();
  const router = useRouter();
  const [localError, setLocalError] = useState<string | null>(null);
  const [localStatus, setLocalStatus] = useState<SignUpStatus>("idle");

  const clerkError = extractClerkError(errors);
  const error = clerkError ?? localError;

  function deriveStatus(): SignUpStatus {
    if (fetchStatus === "fetching") return "loading";
    if (localStatus !== "idle") return localStatus;
    if (clerkError) return "error";
    return "idle";
  }

  const status = deriveStatus();

  const finalize = useCallback(
    async (action: string) => {
      if (!signUp) return;
      const { error: finalizeError } = await signUp.finalize({
        navigate: ({ session, decorateUrl }) => {
          if (session?.currentTask) {
            navigateTo(decorateUrl(`/sign-up/tasks/${session.currentTask.key}`), router);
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
    [signUp, router, redirectUrl],
  );

  const signUpWithEmail = useCallback(
    async (email: string, password: string) => {
      if (!signUp) return;

      setLocalStatus("loading");
      setLocalError(null);

      try {
        const { error: createError } = await signUp.password({
          emailAddress: email,
          password,
        });

        if (createError) {
          logError(new Error(createError.longMessage ?? createError.message), {
            action: "signUpWithEmail",
          });
          setLocalStatus("error");
          setLocalError(createError.longMessage ?? createError.message);
          return;
        }

        if (signUp.status === "complete") {
          await finalize("signUpWithEmail/finalize");
          return;
        }

        if (signUp.status === "missing_requirements") {
          const { error: sendError } = await signUp.verifications.sendEmailCode();
          if (sendError) {
            logError(new Error(sendError.longMessage ?? sendError.message), {
              action: "signUpWithEmail/sendEmailCode",
            });
            setLocalStatus("error");
            setLocalError(sendError.longMessage ?? sendError.message);
            return;
          }
          setLocalStatus("verifying");
        } else if ((signUp.status as string) === "waitlisted") {
          setLocalStatus("waitlisted");
        } else {
          logError(new Error(`Unexpected sign-up status after password creation: ${signUp.status}`), {
            action: "signUpWithEmail",
          });
          setLocalStatus("error");
          setLocalError("We couldn't complete your sign-up. Please try again.");
        }
      } catch (err) {
        logError(err instanceof Error ? err : new Error(String(err)), {
          action: "signUpWithEmail",
        });
        setLocalStatus("error");
        setLocalError("An unexpected error occurred. Please try again.");
      }
    },
    [signUp, finalize],
  );

  const verifyEmail = useCallback(
    async (code: string) => {
      if (!signUp) return;

      setLocalStatus("loading");
      setLocalError(null);

      try {
        const { error: verifyError } = await signUp.verifications.verifyEmailCode({ code });

        if (verifyError) {
          logError(new Error(verifyError.longMessage ?? verifyError.message), {
            action: "verifyEmail",
          });
          setLocalStatus("verifying");
          setLocalError(verifyError.longMessage ?? verifyError.message);
          return;
        }

        if (signUp.status === "complete") {
          await finalize("verifyEmail/finalize");
          return;
        }

        logError(new Error(`Unexpected sign-up status after email verification: ${signUp.status}`), {
          action: "verifyEmail",
          extra: { status: signUp.status },
        });
        setLocalStatus("verifying");
        setLocalError("Your email was verified, but we couldn't complete sign-up. Please try again.");
      } catch (err) {
        logError(err instanceof Error ? err : new Error(String(err)), {
          action: "verifyEmail",
        });
        setLocalStatus("verifying");
        setLocalError("An unexpected error occurred. Please try again.");
      }
    },
    [signUp, finalize],
  );

  const resendCode = useCallback(async () => {
    if (!signUp) return;
    setLocalError(null);
    try {
      const { error: sendError } = await signUp.verifications.sendEmailCode();
      if (sendError) {
        logError(new Error(sendError.longMessage ?? sendError.message), {
          action: "resendVerificationCode",
        });
        setLocalError(sendError.longMessage ?? sendError.message);
      }
    } catch (err) {
      logError(err instanceof Error ? err : new Error(String(err)), {
        action: "resendVerificationCode",
      });
      setLocalError("Failed to resend code. Please try again.");
    }
  }, [signUp]);

  const signUpWithOAuth = useCallback(
    async (provider: "oauth_google" | "oauth_apple") => {
      if (!signUp) return;

      setLocalStatus("loading");
      setLocalError(null);

      try {
        const { error: oauthError } = await signUp.sso({
          strategy: provider,
          redirectUrl,
          redirectCallbackUrl: ssoCallbackUrl,
        });

        if (oauthError) {
          logError(new Error(oauthError.longMessage ?? oauthError.message), {
            action: "signUpWithOAuth",
            extra: { provider },
          });
          setLocalStatus("error");
          setLocalError(oauthError.longMessage ?? oauthError.message);
        }
      } catch (err) {
        logError(err instanceof Error ? err : new Error(String(err)), {
          action: "signUpWithOAuth",
          extra: { provider },
        });
        setLocalStatus("error");
        setLocalError("An unexpected error occurred. Please try again.");
      }
    },
    [signUp, ssoCallbackUrl, redirectUrl],
  );

  return { signUpWithEmail, signUpWithOAuth, verifyEmail, resendCode, status, error };
}
