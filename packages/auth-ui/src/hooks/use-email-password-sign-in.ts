"use client";

import { useCallback, useState } from "react";

import { useRouter } from "next/navigation";

import { useSignIn } from "@clerk/nextjs";

import { extractFieldMessage } from "../clerk-errors";

type SignInStatus = "idle" | "loading" | "verifying_trust" | "needs_second_factor" | "success" | "error";

type SecondFactorStrategy = "totp" | "phone_code" | "backup_code" | "email_code";

function pickSecondFactorStrategy(
  factors: ReadonlyArray<{ strategy: string }> | undefined,
): SecondFactorStrategy | null {
  if (!factors || factors.length === 0) return null;
  // Preference order: TOTP (no server round-trip) > backup_code > phone_code > email_code
  if (factors.some((f) => f.strategy === "totp")) return "totp";
  if (factors.some((f) => f.strategy === "backup_code")) return "backup_code";
  if (factors.some((f) => f.strategy === "phone_code")) return "phone_code";
  if (factors.some((f) => f.strategy === "email_code")) return "email_code";
  return null;
}

interface UseEmailPasswordSignInOptions {
  redirectUrl: string;
  ssoCallbackUrl: string;
}

interface SignInFieldErrors {
  /** Error for the email/identifier field (e.g., "Couldn't find your account"). */
  identifier: string | null;
  /** Error for the password field (e.g., "Password is incorrect"). */
  password: string | null;
  /** Error for the verification code field (MFA, client trust, etc.). */
  code: string | null;
}

interface UseEmailPasswordSignInReturn {
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signInWithOAuth: (provider: "oauth_google" | "oauth_apple") => Promise<void>;
  verifyClientTrust: (code: string) => Promise<void>;
  resendClientTrustCode: () => Promise<void>;
  verifySecondFactor: (code: string) => Promise<void>;
  resetFlow: () => void;
  status: SignInStatus;
  /** True when an API call is in flight — use to disable buttons without changing the rendered view */
  isBusy: boolean;
  /** Combined error for global display. Falls back through Clerk reactive errors → local error. */
  error: string | null;
  /** Field-level errors for inline display next to the corresponding input. */
  fieldErrors: SignInFieldErrors;
  /** True when any field-level error is present. Lets consumers suppress a redundant global alert. */
  hasFieldError: boolean;
  /** The chosen second-factor strategy after sign-in routes to MFA. Null until MFA is required. */
  secondFactorStrategy: SecondFactorStrategy | null;
}

function extractClerkError(errors: ReturnType<typeof useSignIn>["errors"]): string | null {
  return (
    errors?.global?.[0]?.longMessage ??
    errors?.global?.[0]?.message ??
    extractFieldMessage(errors?.fields?.password) ??
    extractFieldMessage(errors?.fields?.identifier) ??
    extractFieldMessage(errors?.fields?.code) ??
    null
  );
}

function extractFieldErrors(errors: ReturnType<typeof useSignIn>["errors"], suppressed: boolean): SignInFieldErrors {
  if (suppressed) return { identifier: null, password: null, code: null };
  return {
    identifier: extractFieldMessage(errors?.fields?.identifier),
    password: extractFieldMessage(errors?.fields?.password),
    code: extractFieldMessage(errors?.fields?.code),
  };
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
  const [secondFactorStrategy, setSecondFactorStrategy] = useState<SecondFactorStrategy | null>(null);
  // Mask Clerk's persistent errors after resetFlow() so they don't leak across view switches.
  // Each new action clears this so a fresh failure surfaces normally.
  const [suppressClerkError, setSuppressClerkError] = useState(false);

  // Prefer Clerk's reactive field errors over local state for password/identifier messages
  const rawClerkError = extractClerkError(errors);
  const clerkError = suppressClerkError ? null : rawClerkError;
  const error = clerkError ?? localError;
  const fieldErrors = extractFieldErrors(errors, suppressClerkError);
  const hasFieldError = Boolean(fieldErrors.identifier || fieldErrors.password || fieldErrors.code);

  function deriveStatus(): SignInStatus {
    // Preserve verification/MFA views during API calls to avoid flashing back to sign-in form
    if (localStatus === "verifying_trust" || localStatus === "needs_second_factor") return localStatus;
    if (fetchStatus === "fetching") return "loading";
    if (localStatus !== "idle") return localStatus;
    if (clerkError) return "error";
    return "idle";
  }

  const status = deriveStatus();
  const isBusy = fetchStatus === "fetching" || localStatus === "loading";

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
        // biome-ignore lint/suspicious/noConsole: client-side error surfacing
        console.error("[auth-ui]", new Error(finalizeError.longMessage ?? finalizeError.message), { action });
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
      setSuppressClerkError(false);

      try {
        const { error: passwordError } = await signIn.password({
          identifier: email,
          password,
        });

        if (passwordError) {
          // biome-ignore lint/suspicious/noConsole: client-side error surfacing
          console.error("[auth-ui]", new Error(passwordError.longMessage ?? passwordError.message), {
            action: "signInWithEmail",
          });
          setLocalStatus("error");
          setLocalError(passwordError.longMessage ?? passwordError.message);
          return;
        }

        if (signIn.status === "needs_client_trust") {
          const { error: sendError } = await signIn.emailCode.sendCode();
          if (sendError) {
            // biome-ignore lint/suspicious/noConsole: client-side error surfacing
            console.error("[auth-ui]", new Error(sendError.longMessage ?? sendError.message), {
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
          const chosen = pickSecondFactorStrategy(signIn.supportedSecondFactors);
          if (!chosen) {
            // biome-ignore lint/suspicious/noConsole: client-side error surfacing
            console.error("[auth-ui]", new Error("No supported second-factor strategy available"), {
              action: "signInWithEmail/needs_second_factor",
            });
            setLocalStatus("error");
            setLocalError("Your account uses a two-factor method that isn't supported here. Please contact support.");
            return;
          }

          setSecondFactorStrategy(chosen);

          // phone_code and email_code are push-based — trigger delivery now so the user receives the code.
          if (chosen === "phone_code") {
            const { error: sendError } = await signIn.mfa.sendPhoneCode();
            if (sendError) {
              // biome-ignore lint/suspicious/noConsole: client-side error surfacing
              console.error("[auth-ui]", new Error(sendError.longMessage ?? sendError.message), {
                action: "signInWithEmail/sendPhoneCode",
              });
              setLocalStatus("error");
              setLocalError(sendError.longMessage ?? sendError.message);
              return;
            }
          } else if (chosen === "email_code") {
            const { error: sendError } = await signIn.mfa.sendEmailCode();
            if (sendError) {
              // biome-ignore lint/suspicious/noConsole: client-side error surfacing
              console.error("[auth-ui]", new Error(sendError.longMessage ?? sendError.message), {
                action: "signInWithEmail/sendEmailCode",
              });
              setLocalStatus("error");
              setLocalError(sendError.longMessage ?? sendError.message);
              return;
            }
          }

          setLocalStatus("needs_second_factor");
          return;
        }

        // biome-ignore lint/suspicious/noConsole: client-side error surfacing
        console.error("[auth-ui]", new Error(`Unexpected sign-in status after password: ${signIn.status}`), {
          action: "signInWithEmail",
        });
        setLocalStatus("error");
        setLocalError("An unexpected error occurred. Please try again.");
      } catch (err) {
        // biome-ignore lint/suspicious/noConsole: client-side error surfacing
        console.error("[auth-ui]", err instanceof Error ? err : new Error(String(err)), {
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

      // Keep "verifying_trust" status to avoid flashing back to the sign-in form.
      // The fetchStatus === "fetching" from Clerk will drive the isLoading state.
      setLocalError(null);
      setSuppressClerkError(false);

      try {
        const { error: verifyError } = await signIn.emailCode.verifyCode({ code });

        if (verifyError) {
          // biome-ignore lint/suspicious/noConsole: client-side error surfacing
          console.error("[auth-ui]", new Error(verifyError.longMessage ?? verifyError.message), {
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

        // biome-ignore lint/suspicious/noConsole: client-side error surfacing
        console.error("[auth-ui]", new Error(`Unexpected sign-in status after client trust verify: ${signIn.status}`), {
          action: "verifyClientTrust",
        });
        setLocalStatus("verifying_trust");
        setLocalError("Verification failed. Please try again.");
      } catch (err) {
        // biome-ignore lint/suspicious/noConsole: client-side error surfacing
        console.error("[auth-ui]", err instanceof Error ? err : new Error(String(err)), {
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
    setSuppressClerkError(false);
    try {
      const { error: sendError } = await signIn.emailCode.sendCode();
      if (sendError) {
        // biome-ignore lint/suspicious/noConsole: client-side error surfacing
        console.error("[auth-ui]", new Error(sendError.longMessage ?? sendError.message), {
          action: "resendClientTrustCode",
        });
        setLocalError(sendError.longMessage ?? sendError.message);
      }
    } catch (err) {
      // biome-ignore lint/suspicious/noConsole: client-side error surfacing
      console.error("[auth-ui]", err instanceof Error ? err : new Error(String(err)), {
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
      setSuppressClerkError(false);

      try {
        const { error: oauthError } = await signIn.sso({
          strategy: provider,
          redirectUrl,
          redirectCallbackUrl: ssoCallbackUrl,
        });

        if (oauthError) {
          // biome-ignore lint/suspicious/noConsole: client-side error surfacing
          console.error("[auth-ui]", new Error(oauthError.longMessage ?? oauthError.message), {
            action: "signInWithOAuth",
            extra: { provider },
          });
          setLocalStatus("error");
          setLocalError(oauthError.longMessage ?? oauthError.message);
        }
        // SSO handles redirect itself — no navigation needed on success
      } catch (err) {
        // biome-ignore lint/suspicious/noConsole: client-side error surfacing
        console.error("[auth-ui]", err instanceof Error ? err : new Error(String(err)), {
          action: "signInWithOAuth",
          extra: { provider },
        });
        setLocalStatus("error");
        setLocalError("An unexpected error occurred. Please try again.");
      }
    },
    [signIn, ssoCallbackUrl, redirectUrl],
  );

  const verifySecondFactor = useCallback(
    async (code: string) => {
      if (!signIn) return;

      // Keep the MFA step mounted; `isBusy` already reflects Clerk's fetch status.
      setLocalError(null);
      setSuppressClerkError(false);

      try {
        // Dispatch to the strategy chosen when we routed into the MFA step.
        // Default to TOTP only if no strategy was chosen (shouldn't happen in practice).
        const strategy = secondFactorStrategy ?? "totp";
        const result =
          strategy === "phone_code"
            ? await signIn.mfa.verifyPhoneCode({ code })
            : strategy === "email_code"
              ? await signIn.mfa.verifyEmailCode({ code })
              : strategy === "backup_code"
                ? await signIn.mfa.verifyBackupCode({ code })
                : await signIn.mfa.verifyTOTP({ code });

        if (result.error) {
          // biome-ignore lint/suspicious/noConsole: client-side error surfacing
          console.error("[auth-ui]", new Error(result.error.longMessage ?? result.error.message), {
            action: "verifySecondFactor",
            extra: { strategy },
          });
          setLocalStatus("needs_second_factor");
          setLocalError(result.error.longMessage ?? result.error.message);
          return;
        }

        if (signIn.status === "complete") {
          await finalize("verifySecondFactor/finalize");
          return;
        }

        // biome-ignore lint/suspicious/noConsole: client-side error surfacing
        console.error("[auth-ui]", new Error(`Unexpected sign-in status after MFA verify: ${signIn.status}`), {
          action: "verifySecondFactor",
          extra: { strategy },
        });
        setLocalStatus("needs_second_factor");
        setLocalError("Verification failed. Please try again.");
      } catch (err) {
        // biome-ignore lint/suspicious/noConsole: client-side error surfacing
        console.error("[auth-ui]", err instanceof Error ? err : new Error(String(err)), {
          action: "verifySecondFactor",
        });
        setLocalStatus("needs_second_factor");
        setLocalError("An unexpected error occurred. Please try again.");
      }
    },
    [signIn, finalize, secondFactorStrategy],
  );

  const resetFlow = useCallback(() => {
    setLocalStatus("idle");
    setLocalError(null);
    setSuppressClerkError(true);
    setSecondFactorStrategy(null);
  }, []);

  return {
    signInWithEmail,
    signInWithOAuth,
    verifyClientTrust,
    resendClientTrustCode,
    verifySecondFactor,
    resetFlow,
    status,
    isBusy,
    error,
    fieldErrors,
    hasFieldError,
    secondFactorStrategy,
  };
}
