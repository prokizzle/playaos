"use client";

import { useCallback, useState } from "react";

import { useRouter } from "next/navigation";

import { useSignUp } from "@clerk/nextjs";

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
  resetFlow: () => void;
  status: SignUpStatus;
  // True while a Clerk API call is in flight OR localStatus is "loading".
  // `status` stays "verifying" during verifyEmail()/resendCode() so the
  // verification card doesn't flash, so callers can't read busy-ness from
  // `status` alone — use this to disable buttons + show spinners.
  isBusy: boolean;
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
  const [suppressClerkError, setSuppressClerkError] = useState(false);

  const rawClerkError = extractClerkError(errors);
  const clerkError = suppressClerkError ? null : rawClerkError;
  const error = clerkError ?? localError;

  function deriveStatus(): SignUpStatus {
    // Preserve the verifying state across API calls — verifyEmail() momentarily
    // triggers fetchStatus "fetching" but the user must stay on the verification
    // card or the form will flash back to the email-entry step mid-call.
    if (localStatus === "verifying") return "verifying";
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
        // biome-ignore lint/suspicious/noConsole: client-side error surfacing
        console.error("[auth-ui]", new Error(finalizeError.longMessage ?? finalizeError.message), { action });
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

      setSuppressClerkError(false);
      setLocalStatus("loading");
      setLocalError(null);

      try {
        const { error: createError } = await signUp.password({
          emailAddress: email,
          password,
        });

        if (createError) {
          // biome-ignore lint/suspicious/noConsole: client-side error surfacing
          console.error("[auth-ui]", new Error(createError.longMessage ?? createError.message), {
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
            // biome-ignore lint/suspicious/noConsole: client-side error surfacing
            console.error("[auth-ui]", new Error(sendError.longMessage ?? sendError.message), {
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
          // biome-ignore lint/suspicious/noConsole: client-side error surfacing
          console.error("[auth-ui]", new Error(`Unexpected sign-up status after password creation: ${signUp.status}`), {
            action: "signUpWithEmail",
          });
          setLocalStatus("error");
          setLocalError("We couldn't complete your sign-up. Please try again.");
        }
      } catch (err) {
        // biome-ignore lint/suspicious/noConsole: client-side error surfacing
        console.error("[auth-ui]", err instanceof Error ? err : new Error(String(err)), {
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

      // Keep "verifying" status to avoid flashing back to the email-entry form.
      // fetchStatus === "fetching" from Clerk drives the busy indicator; deriveStatus
      // preserves "verifying" so the verification card stays mounted.
      setSuppressClerkError(false);
      setLocalError(null);

      try {
        const { error: verifyError } = await signUp.verifications.verifyEmailCode({ code });

        if (verifyError) {
          // biome-ignore lint/suspicious/noConsole: client-side error surfacing
          console.error("[auth-ui]", new Error(verifyError.longMessage ?? verifyError.message), {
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

        // biome-ignore lint/suspicious/noConsole: client-side error surfacing
        console.error("[auth-ui]", new Error(`Unexpected sign-up status after email verification: ${signUp.status}`), {
          action: "verifyEmail",
          extra: { status: signUp.status },
        });
        setLocalStatus("verifying");
        setLocalError("Your email was verified, but we couldn't complete sign-up. Please try again.");
      } catch (err) {
        // biome-ignore lint/suspicious/noConsole: client-side error surfacing
        console.error("[auth-ui]", err instanceof Error ? err : new Error(String(err)), {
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
    setSuppressClerkError(false);
    setLocalError(null);
    try {
      const { error: sendError } = await signUp.verifications.sendEmailCode();
      if (sendError) {
        // biome-ignore lint/suspicious/noConsole: client-side error surfacing
        console.error("[auth-ui]", new Error(sendError.longMessage ?? sendError.message), {
          action: "resendVerificationCode",
        });
        setLocalError(sendError.longMessage ?? sendError.message);
      }
    } catch (err) {
      // biome-ignore lint/suspicious/noConsole: client-side error surfacing
      console.error("[auth-ui]", err instanceof Error ? err : new Error(String(err)), {
        action: "resendVerificationCode",
      });
      setLocalError("Failed to resend code. Please try again.");
    }
  }, [signUp]);

  const signUpWithOAuth = useCallback(
    async (provider: "oauth_google" | "oauth_apple") => {
      if (!signUp) return;

      setSuppressClerkError(false);
      setLocalStatus("loading");
      setLocalError(null);

      try {
        const { error: oauthError } = await signUp.sso({
          strategy: provider,
          redirectUrl,
          redirectCallbackUrl: ssoCallbackUrl,
        });

        if (oauthError) {
          // biome-ignore lint/suspicious/noConsole: client-side error surfacing
          console.error("[auth-ui]", new Error(oauthError.longMessage ?? oauthError.message), {
            action: "signUpWithOAuth",
            extra: { provider },
          });
          setLocalStatus("error");
          setLocalError(oauthError.longMessage ?? oauthError.message);
        }
      } catch (err) {
        // biome-ignore lint/suspicious/noConsole: client-side error surfacing
        console.error("[auth-ui]", err instanceof Error ? err : new Error(String(err)), {
          action: "signUpWithOAuth",
          extra: { provider },
        });
        setLocalStatus("error");
        setLocalError("An unexpected error occurred. Please try again.");
      }
    },
    [signUp, ssoCallbackUrl, redirectUrl],
  );

  const resetFlow = useCallback(() => {
    setLocalStatus("idle");
    setLocalError(null);
    setSuppressClerkError(true);
  }, []);

  const isBusy = fetchStatus === "fetching" || localStatus === "loading";

  return { signUpWithEmail, signUpWithOAuth, verifyEmail, resendCode, resetFlow, status, isBusy, error };
}
