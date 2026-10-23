"use client";

import { useState } from "react";

import { isErr, type Result } from "@/lib/errors/result";

interface EmailSectionActions {
  changeEmail: (newEmail: string) => Promise<Result<void>>;
}

interface EmailSectionProps {
  currentEmail: string;
  actions: EmailSectionActions;
}

export function EmailSection({ currentEmail, actions }: EmailSectionProps) {
  const [newEmail, setNewEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmationSent, setConfirmationSent] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setConfirmationSent(false);

    if (newEmail === currentEmail) {
      setError("New email is the same as your current email");
      return;
    }

    setLoading(true);
    const result = await actions.changeEmail(newEmail);
    setLoading(false);

    if (isErr(result)) {
      setError(result.error);
    } else {
      setConfirmationSent(true);
      setNewEmail("");
    }
  }

  return (
    <div className="card bg-base-100 shadow">
      <div className="card-body">
        <h2 className="card-title">Email Address</h2>
        <p className="text-base-content/60 text-sm">
          Current email: <span className="font-medium text-base-content">{currentEmail}</span>
        </p>
        <form onSubmit={handleSubmit} className="mt-2 space-y-4">
          <fieldset className="fieldset">
            <label className="fieldset-legend" htmlFor="new-email">
              New Email
            </label>
            <input
              id="new-email"
              type="email"
              className="input input-bordered w-full"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              required
              placeholder="Enter new email address"
              autoComplete="email"
            />
          </fieldset>
          {error && <div className="alert alert-error text-sm">{error}</div>}
          {confirmationSent && (
            <div className="alert alert-info text-sm">
              Confirmation link sent to your new email. Your email will update after you confirm.
            </div>
          )}
          <button type="submit" className="btn btn-primary" disabled={loading}>
            {loading ? <span className="loading loading-spinner loading-sm" /> : null}
            Change Email
          </button>
        </form>
      </div>
    </div>
  );
}
