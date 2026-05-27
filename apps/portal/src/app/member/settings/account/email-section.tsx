"use client";

import { useState } from "react";

import { Button } from "@playaos/ui-kit";
import { Mail } from "lucide-react";

interface ActionResult {
  success: boolean;
  error?: string;
}

interface EmailSectionProps {
  currentEmail: string;
  actions: {
    changeEmail: (newEmail: string) => Promise<ActionResult>;
  };
}

export function EmailSection({ currentEmail, actions }: EmailSectionProps) {
  const [newEmail, setNewEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(false);

    if (!newEmail || newEmail === currentEmail) {
      setError("Please enter a different email address");
      return;
    }

    setLoading(true);
    const result = await actions.changeEmail(newEmail);

    if (!result.success) {
      setError(result.error ?? "An error occurred");
    } else {
      setSuccess(true);
      setNewEmail("");
    }
    setLoading(false);
  }

  return (
    <div className="card border border-base-300 bg-base-100">
      <div className="card-body">
        <h2 className="card-title flex items-center gap-2">
          <Mail className="h-5 w-5" />
          Email Address
        </h2>
        <p className="text-base-content/60 text-sm">
          Your current email is <strong>{currentEmail}</strong>.
        </p>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <fieldset className="fieldset">
            <label className="fieldset-legend" htmlFor="new-email">
              New Email Address
            </label>
            <input
              id="new-email"
              type="email"
              className="input input-bordered w-full"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="new@example.com"
              required
              autoComplete="email"
            />
          </fieldset>

          {error && (
            <div role="alert" className="alert alert-error text-sm">
              {error}
            </div>
          )}
          {success && (
            <div role="alert" className="alert alert-success text-sm">
              A verification link has been sent to your new email. Your email will update after confirmation.
            </div>
          )}

          <Button type="submit" variant="primary" loading={loading}>
            {loading ? <span className="loading loading-spinner loading-sm" /> : null}
            Change Email
          </Button>
        </form>
      </div>
    </div>
  );
}
