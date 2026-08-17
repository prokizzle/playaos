"use client";

import { type FormEvent, useState } from "react";

import * as Sentry from "@sentry/nextjs";

import { createBrowserSupabaseClient } from "@/lib/supabase/browser";
import { isWeakOrReusedPasswordError } from "@/lib/supabase-auth-errors";

import { completeInviteAcceptance } from "./actions";

const MIN_PASSWORD_LENGTH = 8;

export function AcceptInviteForm({ email }: { email: string }) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
      return;
    }
    if (password !== confirm) {
      setError("Passwords don't match.");
      return;
    }

    setSubmitting(true);
    try {
      const supabase = createBrowserSupabaseClient();
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) {
        if (isWeakOrReusedPasswordError(updateError)) {
          Sentry.captureMessage("accept-invite password rejected (expected)", {
            level: "warning",
            tags: { area: "auth", flow: "accept-invite", code: updateError.code ?? "unknown" },
          });
        } else {
          Sentry.captureException(updateError, { tags: { area: "auth", flow: "accept-invite" } });
        }
        setError(updateError.message);
        return;
      }

      const result = await completeInviteAcceptance();
      if (!result.ok) {
        setError("Your password was saved, but we couldn't finish sign-in. Please sign in from your camp's page.");
        return;
      }
      window.location.href = result.redirectTo;
    } catch (err) {
      // updateUser / the server action can reject (network, server exception);
      // surface a friendly message instead of an unhandled rejection.
      Sentry.captureException(err, { tags: { area: "auth", flow: "accept-invite" } });
      setError("Something went wrong. Please try again.");
    } finally {
      // Always clear the spinner — on the success path the redirect is already in
      // flight, so resetting here is harmless.
      setSubmitting(false);
    }
  }

  return (
    <main className="mx-auto mt-12 max-w-md px-4">
      <h1 className="font-semibold text-2xl text-base-content">Set your password</h1>
      <p className="mt-1 text-base-content/70 text-sm">Signing in as {email}.</p>
      <form className="mt-6 flex flex-col gap-4" onSubmit={onSubmit}>
        <fieldset className="fieldset">
          <label className="fieldset-legend" htmlFor="password">
            New password
          </label>
          <input
            id="password"
            className="input input-bordered w-full"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />
        </fieldset>
        <fieldset className="fieldset">
          <label className="fieldset-legend" htmlFor="confirm">
            Confirm password
          </label>
          <input
            id="confirm"
            className="input input-bordered w-full"
            type="password"
            autoComplete="new-password"
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
            required
          />
        </fieldset>
        {error ? (
          <div className="alert alert-error text-sm" role="alert">
            {error}
          </div>
        ) : null}
        <button className="btn btn-primary" type="submit" disabled={submitting}>
          {submitting ? "Saving…" : "Set password & continue"}
        </button>
      </form>
    </main>
  );
}
