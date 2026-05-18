"use client";

import { useCallback, useState } from "react";

import { useRouter } from "next/navigation";

import { useSignIn } from "@clerk/nextjs";

import { extractFieldMessage } from "../clerk-errors";

type ForgotPasswordStatus = "idle" | "loading" | "code_sent" | "needs_new_password" | "success" | "error";

interface UseForgotPasswordOptions {
  redirectUrl: string;
}

interface ForgotPasswordFieldErrors {
  /** Error for the email/identifier field. */
  identifier: string | null;
  /** Error for the reset code field. */
  code: string | null;
  /** Error for the new password field. */
  password: string | null;
}

interface UseForgotPasswordReturn {
  sendResetCode: (email: string) => Promise<void>;
  verifyResetCode: (code: string) => Promise<void>;
  submitNewPassword: (password: string) => Promise<void>;
  resetFlow: () => void;
  status: ForgotPasswordStatus;
  /** True when an API call is in flight — use to disable buttons without changing the rendered step */
  isBusy: boolean;
  /** Combined error for global display. Falls back through Clerk reactive errors → local error. */
  error: string | null;
  /** Field-level errors for inline display next to the corresponding input. */
  fieldErrors: ForgotPasswordFieldErrors;
  /** True when any field-level error is present. Lets consumers suppress a redundant global alert. */
  hasFieldError: boolean;
}

function navigateTo(url: string, router: ReturnType<typeof useRouter>) {
  if (url.startsWith("http")) {
    window.location.href = url;
  } else {
    router.push(url);
  }
}

export function useForgotPassword({ redirectUrl }: UseForgotPasswordOptions): UseForgotPasswordReturn {
  const { signIn, errors, fetchStatus } = useSignIn();
  const router = useRouter();
  const [localError, setLocalError] = useState<string | null>(null);
  const [localStatus, setLocalStatus] = useState<ForgotPasswordStatus>("idle");
  // Mask Clerk's persistent field errors after resetFlow() so they don't leak across subview switches.
  // Each new action clears this so a fresh failure surfaces normally.
  const [suppressClerkError, setSuppressClerkError] = useState(false);

  const rawClerkFieldError =
    errors?.global?.[0]?.longMessage ??
    errors?.global?.[0]?.message ??
    extractFieldMessage(errors?.fields?.code) ??
    extractFieldMessage(errors?.fields?.password) ??
    extractFieldMessage(errors?.fields?.identifier) ??
    null;

  const clerkFieldError = suppressClerkError ? null : rawClerkFieldError;
  const error = clerkFieldError ?? localError;
  const fieldErrors: ForgotPasswordFieldErrors = suppressClerkError
    ? { identifier: null, code: null, password: null }
    : {
        identifier: extractFieldMessage(errors?.fields?.identifier),
        code: extractFieldMessage(errors?.fields?.code),
        password: extractFieldMessage(errors?.fields?.password),
      };
  const hasFieldError = Boolean(fieldErrors.identifier || fieldErrors.code || fieldErrors.password);

  function deriveStatus(): ForgotPasswordStatus {
    // Preserve the current step while a request is in flight so the UI doesn't flash back to step 1.
    if (localStatus === "code_sent" || localStatus === "needs_new_password") return localStatus;
    if (fetchStatus === "fetching") return "loading";
    if (localStatus !== "idle") return localStatus;
    if (clerkFieldError) return "error";
    return "idle";
  }

  const status = deriveStatus();
  const isBusy = fetchStatus === "fetching" || localStatus === "loading";

  const sendResetCode = useCallback(
    async (email: string) => {
      if (!signIn) return;

      setLocalStatus("loading");
      setLocalError(null);
      setSuppressClerkError(false);

      try {
        const { error: createError } = await signIn.create({ identifier: email });
        if (createError) {
          // biome-ignore lint/suspicious/noConsole: client-side error surfacing
          console.error("[auth-ui]", new Error(createError.longMessage ?? createError.message), {
            action: "forgotPassword/create",
          });
          setLocalStatus("error");
          setLocalError(createError.longMessage ?? createError.message);
          return;
        }

        const { error: sendError } = await signIn.resetPasswordEmailCode.sendCode();
        if (sendError) {
          // biome-ignore lint/suspicious/noConsole: client-side error surfacing
          console.error("[auth-ui]", new Error(sendError.longMessage ?? sendError.message), {
            action: "forgotPassword/sendCode",
          });
          setLocalStatus("error");
          setLocalError(sendError.longMessage ?? sendError.message);
          return;
        }

        setLocalStatus("code_sent");
      } catch (err) {
        // biome-ignore lint/suspicious/noConsole: client-side error surfacing
        console.error("[auth-ui]", err instanceof Error ? err : new Error(String(err)), {
          action: "forgotPassword/sendResetCode",
        });
        setLocalStatus("error");
        setLocalError("An unexpected error occurred. Please try again.");
      }
    },
    [signIn],
  );

  const verifyResetCode = useCallback(
    async (code: string) => {
      if (!signIn) return;

      // Keep the "code_sent" step rendered; `isBusy` already reflects Clerk's fetch status.
      setLocalError(null);
      setSuppressClerkError(false);

      try {
        const { error: verifyError } = await signIn.resetPasswordEmailCode.verifyCode({ code });
        if (verifyError) {
          // biome-ignore lint/suspicious/noConsole: client-side error surfacing
          console.error("[auth-ui]", new Error(verifyError.longMessage ?? verifyError.message), {
            action: "forgotPassword/verifyCode",
          });
          setLocalStatus("code_sent");
          setLocalError(verifyError.longMessage ?? verifyError.message);
          return;
        }

        if (signIn.status === "needs_new_password") {
          setLocalStatus("needs_new_password");
          return;
        }

        // biome-ignore lint/suspicious/noConsole: client-side error surfacing
        console.error("[auth-ui]", new Error(`Unexpected status after reset code verify: ${signIn.status}`), {
          action: "forgotPassword/verifyCode",
        });
        setLocalStatus("code_sent");
        setLocalError("Verification failed. Please try again.");
      } catch (err) {
        // biome-ignore lint/suspicious/noConsole: client-side error surfacing
        console.error("[auth-ui]", err instanceof Error ? err : new Error(String(err)), {
          action: "forgotPassword/verifyResetCode",
        });
        setLocalStatus("code_sent");
        setLocalError("An unexpected error occurred. Please try again.");
      }
    },
    [signIn],
  );

  const submitNewPassword = useCallback(
    async (password: string) => {
      if (!signIn) return;

      // Keep the "needs_new_password" step rendered; `isBusy` already reflects Clerk's fetch status.
      setLocalError(null);
      setSuppressClerkError(false);

      try {
        const { error: submitError } = await signIn.resetPasswordEmailCode.submitPassword({ password });
        if (submitError) {
          // biome-ignore lint/suspicious/noConsole: client-side error surfacing
          console.error("[auth-ui]", new Error(submitError.longMessage ?? submitError.message), {
            action: "forgotPassword/submitPassword",
          });
          setLocalStatus("needs_new_password");
          setLocalError(submitError.longMessage ?? submitError.message);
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
            // biome-ignore lint/suspicious/noConsole: client-side error surfacing
            console.error("[auth-ui]", new Error(finalizeError.longMessage ?? finalizeError.message), {
              action: "forgotPassword/finalize",
            });
            setLocalStatus("error");
            setLocalError(finalizeError.longMessage ?? finalizeError.message);
            return;
          }

          setLocalStatus("success");
          return;
        }

        if (signIn.status === "needs_second_factor") {
          setLocalStatus("error");
          setLocalError("Multi-factor authentication is required after password reset. Please sign in normally.");
          return;
        }

        // biome-ignore lint/suspicious/noConsole: client-side error surfacing
        console.error("[auth-ui]", new Error(`Unexpected status after password submit: ${signIn.status}`), {
          action: "forgotPassword/submitPassword",
        });
        setLocalStatus("error");
        setLocalError("An unexpected error occurred. Please try again.");
      } catch (err) {
        // biome-ignore lint/suspicious/noConsole: client-side error surfacing
        console.error("[auth-ui]", err instanceof Error ? err : new Error(String(err)), {
          action: "forgotPassword/submitNewPassword",
        });
        setLocalStatus("needs_new_password");
        setLocalError("An unexpected error occurred. Please try again.");
      }
    },
    [signIn, router, redirectUrl],
  );

  const resetFlow = useCallback(() => {
    setLocalStatus("idle");
    setLocalError(null);
    setSuppressClerkError(true);
  }, []);

  return {
    sendResetCode,
    verifyResetCode,
    submitNewPassword,
    resetFlow,
    status,
    isBusy,
    error,
    fieldErrors,
    hasFieldError,
  };
}
