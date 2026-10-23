"use client";

import { useState } from "react";

import { isErr, type Result } from "@/lib/errors/result";

interface PasswordSectionActions {
  changePassword: (currentPassword: string, newPassword: string) => Promise<Result<void>>;
  setPassword: (newPassword: string) => Promise<Result<void>>;
}

interface PasswordSectionProps {
  hasPassword: boolean;
  actions: PasswordSectionActions;
}

export function PasswordSection({ hasPassword, actions }: PasswordSectionProps) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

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
    setLoading(false);

    if (isErr(result)) {
      setError(result.error);
    } else {
      setSuccess(true);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    }
  }

  return (
    <div className="card bg-base-100 shadow">
      <div className="card-body">
        <h2 className="card-title">{hasPassword ? "Change Password" : "Set Password"}</h2>
        {!hasPassword && (
          <p className="text-base-content/60 text-sm">
            You signed up with a social login. Set a password to also sign in with email.
          </p>
        )}
        <form onSubmit={handleSubmit} className="mt-2 space-y-4">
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
              Confirm Password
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
          {error && <div className="alert alert-error text-sm">{error}</div>}
          {success && (
            <div className="alert alert-success text-sm">Password {hasPassword ? "updated" : "set"} successfully.</div>
          )}
          <button type="submit" className="btn btn-primary" disabled={loading}>
            {loading ? <span className="loading loading-spinner loading-sm" /> : null}
            {hasPassword ? "Update Password" : "Set Password"}
          </button>
        </form>
      </div>
    </div>
  );
}
