"use client";

import { type FormEvent, useEffect, useState } from "react";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { useAuth, useSignIn } from "@clerk/nextjs";

import { cn } from "./cn";
import { useEmailPasswordSignIn } from "./hooks/use-email-password-sign-in";
import { useEmailPasswordSignUp } from "./hooks/use-email-password-sign-up";
import { useForgotPassword } from "./hooks/use-forgot-password";
import { GoogleIcon } from "./icons/google-icon";

interface LoginCardProps {
  title: string;
  googleEnabled: boolean;
  appleEnabled: boolean;
  passkeysEnabled: boolean;
  /**
   * When provided, the "Don't have an account?" footer and the matching
   * "Already have an account?" link on sign-up navigate via `<Link>` instead of
   * in-card toggles. Omit for internal toggle-only UX.
   */
  signUpHref?: string;
  /**
   * Destination for external "Sign in" from the sign-up view when `signUpHref`
   * is set (paired external footers).
   */
  signInHref?: string;
  signUpLabel?: string;
  /**
   * Initial view to render. Defaults to "sign-in".
   */
  defaultView?: "sign-in" | "sign-up";
  /**
   * Header for the sign-up view. Defaults to "Create your account".
   */
  signUpTitle?: string;
  /**
   * Post-sign-up redirect destination. Falls back to redirectUrl.
   */
  signUpRedirectUrl?: string;
  // Override the post-sign-in redirect target. Defaults to "/dashboard"
  // (portal default). The auth-app passes the camp-scoped completion URL
  // so the mode/return_to handoff page can finish the flow.
  redirectUrl?: string;
  // Override the SSO callback path Clerk navigates to after OAuth.
  // Defaults to "/login/sso-callback" (portal default).
  ssoCallbackUrl?: string;
}

type View = "sign-in" | "sign-up" | "forgot-password";

export function LoginCard({
  title,
  googleEnabled,
  appleEnabled,
  passkeysEnabled,
  signUpHref,
  signUpLabel,
  signInHref = "/login",
  defaultView,
  signUpTitle,
  signUpRedirectUrl,
  redirectUrl,
  ssoCallbackUrl,
}: LoginCardProps) {
  const accountFooterSignUpHref = signUpHref?.trim() ?? "";
  const accountFooterUsesExternalLinks = accountFooterSignUpHref.length > 0;

  const { isSignedIn, isLoaded: authLoaded } = useAuth();
  const { signIn } = useSignIn();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [mfaCode, setMfaCode] = useState("");
  const [resetEmail, setResetEmail] = useState("");
  const [resetCode, setResetCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [view, setView] = useState<View>(defaultView ?? "sign-in");
  const [passkeyError, setPasskeyError] = useState<string | null>(null);
  const [isPasskeyLoading, setIsPasskeyLoading] = useState(false);

  // Sign-up local state (separate from sign-in email/password so toggling views
  // doesn't bleed values between forms).
  const [signUpEmail, setSignUpEmail] = useState("");
  const [signUpPassword, setSignUpPassword] = useState("");
  const [signUpCode, setSignUpCode] = useState("");

  const signInFlow = useEmailPasswordSignIn({
    redirectUrl: redirectUrl ?? "/dashboard",
    ssoCallbackUrl: ssoCallbackUrl ?? "/login/sso-callback",
  });

  const signUpFlow = useEmailPasswordSignUp({
    redirectUrl: signUpRedirectUrl ?? redirectUrl ?? "/dashboard",
    ssoCallbackUrl: ssoCallbackUrl ?? "/login/sso-callback",
  });

  const forgotFlow = useForgotPassword({ redirectUrl: redirectUrl ?? "/dashboard" });

  useEffect(() => {
    if (isSignedIn) {
      router.push(redirectUrl ?? "/dashboard");
    }
  }, [isSignedIn, router, redirectUrl]);

  // `status` stays "verifying" across verifyEmail()/resendCode() so the
  // verification card doesn't flash. Read busy-ness off the hook's own
  // isBusy field instead — it tracks fetchStatus + localStatus.
  const isSignUpBusy = signUpFlow.isBusy;
  const isLoading =
    !authLoaded || signInFlow.isBusy || forgotFlow.isBusy || isPasskeyLoading || isSignUpBusy || isSignedIn === true;
  const hasSignInFieldError = signInFlow.hasFieldError;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await signInFlow.signInWithEmail(email, password);
  };

  const handleVerifyTrust = async (e: FormEvent) => {
    e.preventDefault();
    await signInFlow.verifyClientTrust(code);
  };

  const handleVerifyMfa = async (e: FormEvent) => {
    e.preventDefault();
    await signInFlow.verifySecondFactor(mfaCode);
  };

  const handleForgotPasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await forgotFlow.sendResetCode(resetEmail);
  };

  const handleVerifyResetCode = async (e: FormEvent) => {
    e.preventDefault();
    await forgotFlow.verifyResetCode(resetCode);
  };

  const handleSubmitNewPassword = async (e: FormEvent) => {
    e.preventDefault();
    await forgotFlow.submitNewPassword(newPassword);
  };

  const handleSignUpSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await signUpFlow.signUpWithEmail(signUpEmail, signUpPassword);
  };

  const handleVerifySignUp = async (e: FormEvent) => {
    e.preventDefault();
    await signUpFlow.verifyEmail(signUpCode);
  };

  const handlePasskeySignIn = async () => {
    if (!signIn) return;
    setPasskeyError(null);
    setIsPasskeyLoading(true);
    try {
      await signIn.passkey();
      if (signIn.status === "complete") {
        await signIn.finalize({
          navigate: ({ session, decorateUrl }) => {
            if (session?.currentTask) {
              const url = decorateUrl(`/sign-in/tasks/${session.currentTask.key}`);
              if (url.startsWith("http")) {
                window.location.href = url;
              } else {
                router.push(url);
              }
              return;
            }
            const url = decorateUrl(redirectUrl ?? "/dashboard");
            if (url.startsWith("http")) {
              window.location.href = url;
            } else {
              router.push(url);
            }
          },
        });
      }
    } catch (err) {
      setPasskeyError(err instanceof Error ? err.message : "Passkey sign-in failed. Please try another method.");
    } finally {
      setIsPasskeyLoading(false);
    }
  };

  const switchToForgotPassword = () => {
    setView("forgot-password");
    setResetEmail(email);
    setPasskeyError(null);
    signUpFlow.resetFlow();
    forgotFlow.resetFlow();
  };

  const switchToSignIn = () => {
    setView("sign-in");
    setPasskeyError(null);
    signUpFlow.resetFlow();
    signInFlow.resetFlow();
    forgotFlow.resetFlow();
  };

  const switchToSignUp = () => {
    setView("sign-up");
    setPasskeyError(null);
    signUpFlow.resetFlow();
    signInFlow.resetFlow();
    forgotFlow.resetFlow();
  };

  // --- MFA verification step ---
  if (signInFlow.status === "needs_second_factor") {
    const mfaPrompt =
      signInFlow.secondFactorStrategy === "phone_code"
        ? "Enter the code we sent to your phone to continue."
        : signInFlow.secondFactorStrategy === "email_code"
          ? "Enter the code we sent to your email to continue."
          : signInFlow.secondFactorStrategy === "backup_code"
            ? "Enter one of your backup codes to continue."
            : "Enter the code from your authenticator app to continue.";

    return (
      <div className="card w-full max-w-md bg-base-100 shadow-xl">
        <div className="card-body">
          <h1 className="mb-2 text-center font-bold text-2xl">Two-factor authentication</h1>
          <p className="mb-4 text-center text-base-content/60 text-sm">{mfaPrompt}</p>

          {!hasSignInFieldError && signInFlow.error && (
            <div className="rounded-lg border border-error/20 bg-error/5 p-3 text-error text-sm" role="alert">
              {signInFlow.error}
            </div>
          )}

          <form onSubmit={handleVerifyMfa}>
            <fieldset className="fieldset mb-4">
              <label className="fieldset-legend" htmlFor="mfa-code">
                Authentication code
              </label>
              <input
                id="mfa-code"
                type="text"
                className={cn("input input-bordered w-full", signInFlow.fieldErrors.code && "input-error")}
                placeholder="Enter 6-digit code"
                value={mfaCode}
                onChange={(e) => setMfaCode(e.target.value)}
                required
                disabled={isLoading}
                autoComplete="one-time-code"
                inputMode="numeric"
                pattern="[0-9]*"
                aria-invalid={signInFlow.fieldErrors.code ? true : undefined}
                aria-describedby={signInFlow.fieldErrors.code ? "mfa-code-error" : undefined}
              />
              {signInFlow.fieldErrors.code && (
                <p id="mfa-code-error" className="mt-1 text-error text-xs" role="alert">
                  {signInFlow.fieldErrors.code}
                </p>
              )}
            </fieldset>

            <button type="submit" className="btn btn-primary btn-block" disabled={isLoading}>
              {isLoading ? <span className="loading loading-spinner" /> : "Verify"}
            </button>
          </form>

          <button type="button" className="btn btn-ghost btn-sm mt-2" onClick={switchToSignIn} disabled={isLoading}>
            Back to sign in
          </button>
        </div>
      </div>
    );
  }

  // --- Device verification step (client trust) ---
  if (signInFlow.status === "verifying_trust") {
    return (
      <div className="card w-full max-w-md bg-base-100 shadow-xl">
        <div className="card-body">
          <h1 className="mb-2 text-center font-bold text-2xl">Check your email</h1>
          <p className="mb-4 text-center text-base-content/60 text-sm">
            We sent a verification code to <strong>{email}</strong> to confirm it&apos;s you.
          </p>

          {!hasSignInFieldError && signInFlow.error && (
            <div className="rounded-lg border border-error/20 bg-error/5 p-3 text-error text-sm" role="alert">
              {signInFlow.error}
            </div>
          )}

          <form onSubmit={handleVerifyTrust}>
            <fieldset className="fieldset mb-4">
              <label className="fieldset-legend" htmlFor="code">
                Verification code
              </label>
              <input
                id="code"
                type="text"
                className={cn("input input-bordered w-full", signInFlow.fieldErrors.code && "input-error")}
                placeholder="Enter 6-digit code"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                required
                disabled={isLoading}
                autoComplete="one-time-code"
                aria-invalid={signInFlow.fieldErrors.code ? true : undefined}
                aria-describedby={signInFlow.fieldErrors.code ? "client-trust-code-error" : undefined}
              />
              {signInFlow.fieldErrors.code && (
                <p id="client-trust-code-error" className="mt-1 text-error text-xs" role="alert">
                  {signInFlow.fieldErrors.code}
                </p>
              )}
            </fieldset>

            <button type="submit" className="btn btn-primary btn-block" disabled={isLoading}>
              {isLoading ? <span className="loading loading-spinner" /> : "Verify"}
            </button>
          </form>

          <button
            type="button"
            className="btn btn-ghost btn-sm mt-2"
            onClick={signInFlow.resendClientTrustCode}
            disabled={isLoading}
          >
            Resend code
          </button>
        </div>
      </div>
    );
  }

  // --- Forgot password flow ---
  if (view === "forgot-password") {
    return (
      <ForgotPasswordCard
        {...{
          forgotFlow,
          isLoading,
          resetEmail,
          setResetEmail,
          resetCode,
          setResetCode,
          newPassword,
          setNewPassword,
          handleForgotPasswordSubmit,
          handleVerifyResetCode,
          handleSubmitNewPassword,
          switchToSignIn,
        }}
      />
    );
  }

  // --- Sign-up flow ---
  if (view === "sign-up") {
    // Waitlist confirmation step
    if (signUpFlow.status === "waitlisted") {
      return (
        <div className="card w-full max-w-md bg-base-100 shadow-xl">
          <div className="card-body items-center text-center">
            <h1 className="mb-2 font-bold text-2xl">You&apos;re on the list!</h1>
            <p className="text-base-content/60 text-sm">
              Thanks for signing up. We&apos;ll email <strong>{signUpEmail}</strong> when your account is ready.
            </p>
          </div>
        </div>
      );
    }

    // Verification code step
    if (signUpFlow.status === "verifying") {
      return (
        <>
          <div className="card w-full max-w-md bg-base-100 shadow-xl">
            <div className="card-body">
              <h1 className="mb-2 text-center font-bold text-2xl">Verify your email</h1>
              <p className="mb-4 text-center text-base-content/60 text-sm">
                We sent a verification code to <strong>{signUpEmail}</strong>
              </p>

              {signUpFlow.error && (
                <div className="alert alert-error mb-4">
                  <span>{signUpFlow.error}</span>
                </div>
              )}

              <form onSubmit={handleVerifySignUp}>
                <fieldset className="fieldset mb-4">
                  <label className="fieldset-legend" htmlFor="sign-up-code">
                    Verification code
                  </label>
                  <input
                    id="sign-up-code"
                    type="text"
                    className="input input-bordered w-full"
                    placeholder="Enter 6-digit code"
                    value={signUpCode}
                    onChange={(e) => setSignUpCode(e.target.value)}
                    required
                    disabled={isLoading}
                    autoComplete="one-time-code"
                  />
                </fieldset>

                <button type="submit" className="btn btn-primary btn-block" disabled={isLoading}>
                  {isLoading ? <span className="loading loading-spinner" /> : "Verify"}
                </button>
              </form>

              <button
                type="button"
                className="btn btn-ghost btn-sm mt-2"
                onClick={signUpFlow.resendCode}
                disabled={isLoading}
              >
                Resend code
              </button>
            </div>
          </div>
          <div id="clerk-captcha" />
        </>
      );
    }

    // Default sign-up form
    return (
      <>
        <div className="card w-full max-w-md bg-base-100 shadow-xl">
          <div className="card-body">
            <h1 className="mb-4 text-center font-bold text-2xl">{signUpTitle ?? "Create your account"}</h1>

            {signUpFlow.error && (
              <div className="alert alert-error mb-4">
                <span>{signUpFlow.error}</span>
              </div>
            )}

            <form onSubmit={handleSignUpSubmit}>
              <fieldset className="fieldset mb-3">
                <label className="fieldset-legend" htmlFor="sign-up-email">
                  Email
                </label>
                <input
                  id="sign-up-email"
                  type="email"
                  className="input input-bordered w-full"
                  placeholder="you@example.com"
                  value={signUpEmail}
                  onChange={(e) => setSignUpEmail(e.target.value)}
                  required
                  disabled={isLoading}
                  autoComplete="email"
                />
              </fieldset>

              <fieldset className="fieldset mb-4">
                <label className="fieldset-legend" htmlFor="sign-up-password">
                  Password
                </label>
                <input
                  id="sign-up-password"
                  type="password"
                  className="input input-bordered w-full"
                  placeholder="Create a password"
                  value={signUpPassword}
                  onChange={(e) => setSignUpPassword(e.target.value)}
                  required
                  disabled={isLoading}
                  autoComplete="new-password"
                />
              </fieldset>

              <button type="submit" className="btn btn-primary btn-block" disabled={isLoading}>
                {isLoading ? <span className="loading loading-spinner" /> : "Create account"}
              </button>
            </form>

            {(googleEnabled || appleEnabled) && (
              <>
                <div className="divider">or</div>

                {googleEnabled && (
                  <button
                    type="button"
                    className="btn btn-outline btn-block mb-2 gap-2"
                    onClick={() => signUpFlow.signUpWithOAuth("oauth_google")}
                    disabled={isLoading}
                  >
                    <GoogleIcon />
                    Continue with Google
                  </button>
                )}

                {appleEnabled && (
                  <button
                    type="button"
                    className="btn btn-outline btn-block"
                    onClick={() => signUpFlow.signUpWithOAuth("oauth_apple")}
                    disabled={isLoading}
                  >
                    Continue with Apple
                  </button>
                )}
              </>
            )}

            <p className="mt-4 text-center text-base-content/60 text-sm">
              Already have an account?{" "}
              {accountFooterUsesExternalLinks ? (
                <Link href={signInHref} className="link link-primary">
                  Sign in
                </Link>
              ) : (
                <button type="button" className="link link-primary" onClick={switchToSignIn}>
                  Sign in
                </button>
              )}
            </p>
          </div>
        </div>
        <div id="clerk-captcha" />
      </>
    );
  }

  // --- Main sign-in form ---
  return (
    <div className="card w-full max-w-md bg-base-100 shadow-xl">
      <div className="card-body">
        <h1 className="mb-4 text-center font-bold text-2xl">{title}</h1>

        <form onSubmit={handleSubmit}>
          <fieldset className="fieldset mb-3">
            <label className="fieldset-legend" htmlFor="email">
              Email
            </label>
            <input
              id="email"
              type="email"
              className={cn("input input-bordered w-full", signInFlow.fieldErrors.identifier && "input-error")}
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              disabled={isLoading}
              autoComplete="email"
              aria-invalid={signInFlow.fieldErrors.identifier ? true : undefined}
              aria-describedby={signInFlow.fieldErrors.identifier ? "email-error" : undefined}
            />
            {signInFlow.fieldErrors.identifier && (
              <p id="email-error" className="mt-1 text-error text-xs" role="alert">
                {signInFlow.fieldErrors.identifier}
              </p>
            )}
          </fieldset>

          <fieldset className="fieldset mb-1">
            <label className="fieldset-legend" htmlFor="password">
              Password
            </label>
            <input
              id="password"
              type="password"
              className={cn("input input-bordered w-full", signInFlow.fieldErrors.password && "input-error")}
              placeholder="Enter your password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              disabled={isLoading}
              autoComplete="current-password"
              aria-invalid={signInFlow.fieldErrors.password ? true : undefined}
              aria-describedby={signInFlow.fieldErrors.password ? "password-error" : undefined}
            />
            {signInFlow.fieldErrors.password && (
              <p id="password-error" className="mt-1 text-error text-xs" role="alert">
                {signInFlow.fieldErrors.password}
              </p>
            )}
          </fieldset>

          <div className="mb-4 flex justify-end">
            <button type="button" className="btn btn-ghost btn-xs text-primary" onClick={switchToForgotPassword}>
              Forgot password?
            </button>
          </div>

          <button type="submit" className="btn btn-primary btn-block" disabled={isLoading}>
            {isLoading ? <span className="loading loading-spinner" /> : "Sign in"}
          </button>

          {!hasSignInFieldError && (signInFlow.error || passkeyError) && (
            <div className="mt-3 rounded-lg border border-error/30 bg-error/10 p-3 text-error text-sm" role="alert">
              {signInFlow.error ?? passkeyError}
            </div>
          )}
        </form>

        {passkeysEnabled && (
          <button
            type="button"
            className="btn btn-outline btn-block mt-2 gap-2"
            onClick={handlePasskeySignIn}
            disabled={isLoading}
          >
            <PasskeyIcon />
            Sign in with passkey
          </button>
        )}

        {(googleEnabled || appleEnabled) && (
          <>
            <div className="divider">or</div>

            {googleEnabled && (
              <button
                type="button"
                className="btn btn-outline btn-block mb-2 gap-2"
                onClick={() => signInFlow.signInWithOAuth("oauth_google")}
                disabled={isLoading}
              >
                <GoogleIcon />
                Continue with Google
              </button>
            )}

            {appleEnabled && (
              <button
                type="button"
                className="btn btn-outline btn-block"
                onClick={() => signInFlow.signInWithOAuth("oauth_apple")}
                disabled={isLoading}
              >
                Continue with Apple
              </button>
            )}
          </>
        )}

        <p className="mt-4 text-center text-base-content/60 text-sm">
          Don&apos;t have an account?{" "}
          {accountFooterUsesExternalLinks ? (
            <Link href={accountFooterSignUpHref} className="link link-primary">
              {signUpLabel ?? "Sign up"}
            </Link>
          ) : (
            <button type="button" className="link link-primary" onClick={switchToSignUp}>
              {signUpLabel ?? "Sign up"}
            </button>
          )}
        </p>
      </div>
    </div>
  );
}

// --- Forgot Password Sub-Card ---

interface ForgotPasswordCardProps {
  forgotFlow: ReturnType<typeof useForgotPassword>;
  isLoading: boolean;
  resetEmail: string;
  setResetEmail: (v: string) => void;
  resetCode: string;
  setResetCode: (v: string) => void;
  newPassword: string;
  setNewPassword: (v: string) => void;
  handleForgotPasswordSubmit: (e: FormEvent) => Promise<void>;
  handleVerifyResetCode: (e: FormEvent) => Promise<void>;
  handleSubmitNewPassword: (e: FormEvent) => Promise<void>;
  switchToSignIn: () => void;
}

function ForgotPasswordCard({
  forgotFlow,
  isLoading,
  resetEmail,
  setResetEmail,
  resetCode,
  setResetCode,
  newPassword,
  setNewPassword,
  handleForgotPasswordSubmit,
  handleVerifyResetCode,
  handleSubmitNewPassword,
  switchToSignIn,
}: ForgotPasswordCardProps) {
  const hasFieldError = forgotFlow.hasFieldError;

  // Step 3: Set new password
  if (forgotFlow.status === "needs_new_password") {
    return (
      <div className="card w-full max-w-md bg-base-100 shadow-xl">
        <div className="card-body">
          <h1 className="mb-2 text-center font-bold text-2xl">Set new password</h1>
          <p className="mb-4 text-center text-base-content/60 text-sm">Enter your new password below.</p>

          {!hasFieldError && forgotFlow.error && (
            <div className="rounded-lg border border-error/20 bg-error/5 p-3 text-error text-sm" role="alert">
              {forgotFlow.error}
            </div>
          )}

          <form onSubmit={handleSubmitNewPassword}>
            <fieldset className="fieldset mb-4">
              <label className="fieldset-legend" htmlFor="new-password">
                New password
              </label>
              <input
                id="new-password"
                type="password"
                className={cn("input input-bordered w-full", forgotFlow.fieldErrors.password && "input-error")}
                placeholder="Enter new password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
                disabled={isLoading}
                autoComplete="new-password"
                aria-invalid={forgotFlow.fieldErrors.password ? true : undefined}
                aria-describedby={forgotFlow.fieldErrors.password ? "new-password-error" : undefined}
              />
              {forgotFlow.fieldErrors.password && (
                <p id="new-password-error" className="mt-1 text-error text-xs" role="alert">
                  {forgotFlow.fieldErrors.password}
                </p>
              )}
            </fieldset>

            <button type="submit" className="btn btn-primary btn-block" disabled={isLoading}>
              {isLoading ? <span className="loading loading-spinner" /> : "Set password"}
            </button>
          </form>
        </div>
      </div>
    );
  }

  // Step 2: Verify reset code
  if (forgotFlow.status === "code_sent") {
    return (
      <div className="card w-full max-w-md bg-base-100 shadow-xl">
        <div className="card-body">
          <h1 className="mb-2 text-center font-bold text-2xl">Check your email</h1>
          <p className="mb-4 text-center text-base-content/60 text-sm">
            We sent a password reset code to <strong>{resetEmail}</strong>.
          </p>

          {!hasFieldError && forgotFlow.error && (
            <div className="rounded-lg border border-error/20 bg-error/5 p-3 text-error text-sm" role="alert">
              {forgotFlow.error}
            </div>
          )}

          <form onSubmit={handleVerifyResetCode}>
            <fieldset className="fieldset mb-4">
              <label className="fieldset-legend" htmlFor="reset-code">
                Reset code
              </label>
              <input
                id="reset-code"
                type="text"
                className={cn("input input-bordered w-full", forgotFlow.fieldErrors.code && "input-error")}
                placeholder="Enter 6-digit code"
                value={resetCode}
                onChange={(e) => setResetCode(e.target.value)}
                required
                disabled={isLoading}
                autoComplete="one-time-code"
                aria-invalid={forgotFlow.fieldErrors.code ? true : undefined}
                aria-describedby={forgotFlow.fieldErrors.code ? "reset-code-error" : undefined}
              />
              {forgotFlow.fieldErrors.code && (
                <p id="reset-code-error" className="mt-1 text-error text-xs" role="alert">
                  {forgotFlow.fieldErrors.code}
                </p>
              )}
            </fieldset>

            <button type="submit" className="btn btn-primary btn-block" disabled={isLoading}>
              {isLoading ? <span className="loading loading-spinner" /> : "Verify code"}
            </button>
          </form>

          <button type="button" className="btn btn-ghost btn-sm mt-2" onClick={switchToSignIn} disabled={isLoading}>
            Back to sign in
          </button>
        </div>
      </div>
    );
  }

  // Step 1: Enter email to request reset
  return (
    <div className="card w-full max-w-md bg-base-100 shadow-xl">
      <div className="card-body">
        <h1 className="mb-2 text-center font-bold text-2xl">Reset your password</h1>
        <p className="mb-4 text-center text-base-content/60 text-sm">
          Enter your email and we&apos;ll send you a code to reset your password.
        </p>

        <form onSubmit={handleForgotPasswordSubmit}>
          <fieldset className="fieldset mb-4">
            <label className="fieldset-legend" htmlFor="reset-email">
              Email
            </label>
            <input
              id="reset-email"
              type="email"
              className={cn("input input-bordered w-full", forgotFlow.fieldErrors.identifier && "input-error")}
              placeholder="you@example.com"
              value={resetEmail}
              onChange={(e) => setResetEmail(e.target.value)}
              required
              disabled={isLoading}
              aria-invalid={forgotFlow.fieldErrors.identifier ? true : undefined}
              aria-describedby={forgotFlow.fieldErrors.identifier ? "reset-email-error" : undefined}
            />
            {forgotFlow.fieldErrors.identifier && (
              <p id="reset-email-error" className="mt-1 text-error text-xs" role="alert">
                {forgotFlow.fieldErrors.identifier}
              </p>
            )}
          </fieldset>

          <button type="submit" className="btn btn-primary btn-block" disabled={isLoading}>
            {isLoading ? <span className="loading loading-spinner" /> : "Send reset code"}
          </button>

          {!hasFieldError && forgotFlow.error && (
            <div className="mt-3 rounded-lg border border-error/30 bg-error/10 p-3 text-error text-sm" role="alert">
              {forgotFlow.error}
            </div>
          )}
        </form>

        <button type="button" className="btn btn-ghost btn-sm mt-2" onClick={switchToSignIn} disabled={isLoading}>
          Back to sign in
        </button>
      </div>
    </div>
  );
}

// --- Passkey Icon ---

function PasskeyIcon({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M2 18v3c0 .6.4 1 1 1h4v-3h3v-3h2l1.4-1.4a6.5 6.5 0 1 0-4-4Z" />
      <circle cx="16.5" cy="7.5" r=".5" fill="currentColor" />
    </svg>
  );
}
