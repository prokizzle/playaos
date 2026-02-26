"use client";

import { useState } from "react";

import { useFormStatus } from "react-dom";

import { logError } from "@/lib/errors/logger";

import { updatePassword } from "./actions";

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      className="btn border-none bg-primary text-primary-content hover:bg-primary/90"
      disabled={pending}
    >
      {pending ? <span className="loading loading-spinner loading-sm" /> : null}
      {pending ? "Updating\u2026" : "Update password"}
    </button>
  );
}

export function ResetPasswordForm() {
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(formData: FormData) {
    try {
      setError(null);
      const result = await updatePassword(formData);
      if (result?.error) {
        setError(result.error);
      }
      // On success, the server action redirects
    } catch (err) {
      logError(err, { action: "resetPassword" });
      setError(err instanceof Error ? err.message : "An unexpected error occurred");
    }
  }

  return (
    <div className="space-y-6">
      <form action={handleSubmit} className="flex flex-col gap-3">
        <input
          name="password"
          type="password"
          placeholder="New password"
          required
          minLength={8}
          autoComplete="new-password"
          className="input border border-base-300 bg-white"
        />
        <input
          name="confirmPassword"
          type="password"
          placeholder="Confirm new password"
          required
          minLength={8}
          autoComplete="new-password"
          className="input border border-base-300 bg-white"
        />
        <SubmitButton />
      </form>

      {error && (
        <div role="alert" className="alert alert-error">
          <span>{error}</span>
        </div>
      )}
    </div>
  );
}
