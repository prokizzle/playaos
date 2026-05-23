"use client";

import { useState } from "react";

import { useUser } from "@clerk/nextjs";
import { Key } from "lucide-react";

interface ActionResult {
  success: boolean;
  data?: unknown;
  error?: string;
}

interface PasswordSectionActions {
  changePassword: (currentPassword: string, newPassword: string) => Promise<ActionResult>;
  setPassword: (newPassword: string) => Promise<ActionResult>;
}

interface PasswordSectionProps {
  hasPassword: boolean;
  actions: PasswordSectionActions;
}

export function PasswordSection({ hasPassword, actions }: PasswordSectionProps) {
  const { user } = useUser();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(false);

    if (newPassword.length < 8) {
      setError("Password must be at least 8 characters");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match");
      return;
    }

    setLoading(true);
    const result = hasPassword
      ? await actions.changePassword(currentPassword, newPassword)
      : await actions.setPassword(newPassword);

    if (!result.success) {
      setError(result.error ?? "An error occurred");
    } else {
      setSuccess(true);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    }
    setLoading(false);
  }

  if (!user) return null;

  return (
    <div className="card border border-base-300 bg-base-100">
      <div className="card-body">
        <h2 className="card-title flex items-center gap-2">
          <Key className="h-5 w-5" />
          {hasPassword ? "Change Password" : "Set Password"}
        </h2>
        <p className="text-base-content/60 text-sm">
          {hasPassword
            ? "Update your password to keep your account secure."
            : "You signed in with a social account. Set a password to enable email/password login."}
        </p>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          {hasPassword && (
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="current-password">
                Current Password
              </label>
              <input
                id="current-password"
                type="password"
                className="input input-bordered w-full"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
                autoComplete="current-password"
              />
            </fieldset>
          )}

          <fieldset className="fieldset">
            <label className="fieldset-legend" htmlFor="new-password">
              New Password
            </label>
            <input
              id="new-password"
              type="password"
              className="input input-bordered w-full"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
              minLength={8}
              autoComplete="new-password"
            />
          </fieldset>

          <fieldset className="fieldset">
            <label className="fieldset-legend" htmlFor="confirm-password">
              Confirm New Password
            </label>
            <input
              id="confirm-password"
              type="password"
              className="input input-bordered w-full"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
              minLength={8}
              autoComplete="new-password"
            />
          </fieldset>

          {error && (
            <div role="alert" className="alert alert-error text-sm">
              {error}
            </div>
          )}
          {success && (
            <div role="alert" className="alert alert-success text-sm">
              Password {hasPassword ? "changed" : "set"} successfully.
            </div>
          )}

          <button type="submit" className="btn btn-primary" disabled={loading}>
            {loading ? <span className="loading loading-spinner loading-sm" /> : null}
            {hasPassword ? "Change Password" : "Set Password"}
          </button>
        </form>
      </div>
    </div>
  );
}
