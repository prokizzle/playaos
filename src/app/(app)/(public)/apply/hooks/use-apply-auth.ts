"use client";

import { useCallback, useMemo, useRef, useState } from "react";

import { useRouter } from "next/navigation";

import { logError, logWarning } from "@playa-os/portal-infra/errors/logger";
import { createBrowserSupabaseClient } from "@playa-os/portal-infra/supabase/browser";

import { sendMagicLink } from "../actions";

type ApplyAuthStatus = "idle" | "sending" | "verifying" | "success" | "error";

export function useApplyAuth() {
  const router = useRouter();
  const supabase = useMemo(() => {
    try {
      return createBrowserSupabaseClient();
    } catch (err) {
      logError(err instanceof Error ? err : new Error(String(err)), { action: "applyAuth/createClient" });
      return null;
    }
  }, []);

  const [status, setStatus] = useState<ApplyAuthStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [isFetching, setIsFetching] = useState(false);
  const emailRef = useRef<string>("");
  const marketingOptInRef = useRef<boolean>(false);

  const saveMarketingOptIn = useCallback(async () => {
    const email = emailRef.current;
    const optIn = marketingOptInRef.current;
    if (!email || !optIn) return;

    try {
      await sendMagicLink(email, optIn);
    } catch (_err) {
      logWarning("Failed to save marketing opt-in", {
        action: "applyAuth/saveMarketingOptIn",
        extra: { email },
      });
    }
  }, []);

  const sendCode = useCallback(
    async (email: string, firstName: string, lastName: string, marketingOptIn: boolean) => {
      setStatus("sending");
      setError(null);
      emailRef.current = email;
      marketingOptInRef.current = marketingOptIn;

      try {
        if (!supabase) {
          setError("Email verification is temporarily unavailable. Please try again later.");
          setStatus("error");
          return;
        }

        const { error: otpError } = await supabase.auth.signInWithOtp({
          email,
          options: {
            shouldCreateUser: true,
            data: { first_name: firstName, last_name: lastName },
          },
        });

        if (otpError) {
          setError(otpError.message);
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
    [supabase],
  );

  const verifyCode = useCallback(
    async (code: string) => {
      setError(null);
      setIsFetching(true);

      try {
        if (!supabase) {
          setError("Email verification is temporarily unavailable. Please try again later.");
          return;
        }

        const { data, error: verifyError } = await supabase.auth.verifyOtp({
          email: emailRef.current,
          token: code,
          type: "email",
        });

        if (verifyError) {
          setError(verifyError.message);
          return;
        }
        if (!data.session) {
          setError("Verification failed. Please try again.");
          return;
        }

        const sessionResponse = await fetch("/api/auth/session", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            accessToken: data.session.access_token,
            refreshToken: data.session.refresh_token,
          }),
        });
        if (!sessionResponse.ok) {
          setError("Verification failed. Please try again.");
          return;
        }

        // Save marketing opt-in after email ownership is proven
        await saveMarketingOptIn();

        setStatus("success");
        router.push("/apply");
      } catch (err) {
        logError(err instanceof Error ? err : new Error(String(err)), { action: "applyAuth/verifyCode" });
        setError("Verification failed. Please try again.");
      } finally {
        setIsFetching(false);
      }
    },
    [supabase, router, saveMarketingOptIn],
  );

  const resendCode = useCallback(async () => {
    setError(null);

    try {
      if (!supabase) {
        setError("Email verification is temporarily unavailable. Please try again later.");
        return;
      }

      const { error: otpError } = await supabase.auth.signInWithOtp({
        email: emailRef.current,
      });
      if (otpError) setError(otpError.message);
    } catch (err) {
      logError(err instanceof Error ? err : new Error(String(err)), { action: "applyAuth/resendCode" });
      setError("Failed to resend code. Please try again.");
    }
  }, [supabase]);

  return { sendCode, verifyCode, resendCode, status, error, isFetching, supabaseReady: Boolean(supabase) };
}
