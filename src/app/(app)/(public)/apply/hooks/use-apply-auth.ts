"use client";

import { useCallback, useRef, useState } from "react";

import { useRouter } from "next/navigation";

import { useSignIn, useSignUp } from "@clerk/nextjs";
import { logError, logWarning } from "@playa-os/portal-infra/errors/logger";

import { sendMagicLink } from "../actions";

type ApplyAuthStatus = "idle" | "sending" | "verifying" | "success" | "error";
type AuthMode = "sign-up" | "sign-in";

export function useApplyAuth() {
  const { signUp, fetchStatus: signUpFetchStatus } = useSignUp();
  const { signIn, fetchStatus: signInFetchStatus } = useSignIn();
  const router = useRouter();

  const [status, setStatus] = useState<ApplyAuthStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const modeRef = useRef<AuthMode>("sign-up");
  const emailRef = useRef<string>("");
  const marketingOptInRef = useRef<boolean>(false);

  const isFetching = signUpFetchStatus === "fetching" || signInFetchStatus === "fetching";
  const clerkReady = !!signUp && !!signIn;

  const saveMarketingOptIn = useCallback(() => {
    const email = emailRef.current;
    const optIn = marketingOptInRef.current;
    if (!email || !optIn) return;

    sendMagicLink(email, optIn).catch((_err) => {
      logWarning("Failed to save marketing opt-in", {
        action: "applyAuth/saveMarketingOptIn",
        extra: { email },
      });
    });
  }, []);

  const sendCode = useCallback(
    async (email: string, firstName: string, lastName: string, marketingOptIn: boolean) => {
      if (!signUp || !signIn) {
        setError("Authentication is still loading. Please try again.");
        return;
      }

      setStatus("sending");
      setError(null);
      emailRef.current = email;
      marketingOptInRef.current = marketingOptIn;

      try {
        // Try sign-up first (new user)
        const { error: createError } = await signUp.create({
          emailAddress: email,
          firstName,
          lastName,
        });

        if (createError) {
          // Check if user already exists -> switch to sign-in
          if (signUp.isTransferable) {
            modeRef.current = "sign-in";
            const { error: sendError } = await signIn.emailCode.sendCode({ emailAddress: email });
            if (sendError) {
              setError(sendError.longMessage ?? sendError.message);
              setStatus("error");
              return;
            }
            setStatus("verifying");
            return;
          }

          setError(createError.longMessage ?? createError.message);
          setStatus("error");
          return;
        }

        // Sign-up created -- send verification code
        modeRef.current = "sign-up";
        const { error: verifyError } = await signUp.verifications.sendEmailCode();
        if (verifyError) {
          setError(verifyError.longMessage ?? verifyError.message);
          setStatus("error");
          return;
        }

        setStatus("verifying");
      } catch (err) {
        logError(err instanceof Error ? err : new Error(String(err)), { action: "applyAuth/sendCode" });
        setError("Something went wrong. Please try again.");
        setStatus("error");
      }
    },
    [signUp, signIn],
  );

  const verifyCode = useCallback(
    async (code: string) => {
      if (!signUp || !signIn) {
        setError("Authentication is still loading. Please try again.");
        return;
      }

      setError(null);

      try {
        if (modeRef.current === "sign-up") {
          const { error: verifyError } = await signUp.verifications.verifyEmailCode({ code });
          if (verifyError) {
            setError(verifyError.longMessage ?? verifyError.message);
            return;
          }

          if (signUp.status !== "complete") {
            logError(new Error(`Unexpected signUp status after verification: ${signUp.status}`), {
              action: "applyAuth/verifyCode",
            });
            setError("Additional verification is required. Please contact support.");
            setStatus("error");
            return;
          }

          // Save marketing opt-in after email ownership is proven
          saveMarketingOptIn();

          await signUp.finalize({
            navigate: ({ decorateUrl }) => {
              const url = decorateUrl("/apply");
              if (url.startsWith("http")) {
                window.location.href = url;
              } else {
                router.push(url);
              }
            },
          });
          setStatus("success");
        } else {
          const { error: verifyError } = await signIn.emailCode.verifyCode({ code });
          if (verifyError) {
            setError(verifyError.longMessage ?? verifyError.message);
            return;
          }

          if (signIn.status !== "complete") {
            logError(new Error(`Unexpected signIn status after verification: ${signIn.status}`), {
              action: "applyAuth/verifyCode",
            });
            setError("Additional verification is required. Please contact support.");
            setStatus("error");
            return;
          }

          // Save marketing opt-in after email ownership is proven
          saveMarketingOptIn();

          await signIn.finalize({
            navigate: ({ decorateUrl }) => {
              const url = decorateUrl("/apply");
              if (url.startsWith("http")) {
                window.location.href = url;
              } else {
                router.push(url);
              }
            },
          });
          setStatus("success");
        }
      } catch (err) {
        logError(err instanceof Error ? err : new Error(String(err)), { action: "applyAuth/verifyCode" });
        setError("Verification failed. Please try again.");
        setStatus("error");
      }
    },
    [signUp, signIn, router, saveMarketingOptIn],
  );

  const resendCode = useCallback(async () => {
    if (!signUp || !signIn) {
      setError("Authentication is still loading. Please try again.");
      return;
    }
    setError(null);

    try {
      if (modeRef.current === "sign-up") {
        const { error: err } = await signUp.verifications.sendEmailCode();
        if (err) setError(err.longMessage ?? err.message);
      } else {
        const { error: err } = await signIn.emailCode.sendCode({ emailAddress: emailRef.current });
        if (err) setError(err.longMessage ?? err.message);
      }
    } catch (err) {
      logError(err instanceof Error ? err : new Error(String(err)), { action: "applyAuth/resendCode" });
      setError("Failed to resend code. Please try again.");
    }
  }, [signUp, signIn]);

  return { sendCode, verifyCode, resendCode, status, error, isFetching, clerkReady };
}
