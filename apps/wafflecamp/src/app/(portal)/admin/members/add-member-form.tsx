"use client";

import { useState } from "react";

const ROLES = ["admin", "member", "applicant"] as const;
const STATUSES = ["active", "pending", "registered", "rejected", "inactive"] as const;

export interface InviteUserFormActions {
  inviteUser: (formData: FormData) => Promise<{ error?: string }>;
}

interface InviteUserFormProps {
  actions: InviteUserFormActions;
}

export function InviteUserForm({ actions }: InviteUserFormProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(formData: FormData) {
    setLoading(true);
    setError(null);

    const result = await actions.inviteUser(formData);

    if (result.error) {
      setError(result.error);
    }

    setLoading(false);
  }

  return (
    <div className="card bg-base-100 shadow">
      <div className="card-body border-base-300 border-b">
        <h2 className="font-semibold text-base-content text-lg">Add Member</h2>
      </div>
      <div className="card-body">
        <form action={handleSubmit} className="grid grid-cols-1 gap-4 sm:flex sm:flex-wrap sm:items-end">
          <div className="grid grid-cols-2 gap-3 sm:contents">
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="first_name">
                First Name
              </label>
              <input
                id="first_name"
                name="first_name"
                type="text"
                required
                className="input input-bordered w-full bg-base-200 sm:w-36"
              />
            </fieldset>
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="last_name">
                Last Name
              </label>
              <input
                id="last_name"
                name="last_name"
                type="text"
                required
                className="input input-bordered w-full bg-base-200 sm:w-36"
              />
            </fieldset>
          </div>
          <fieldset className="fieldset">
            <label className="fieldset-legend" htmlFor="email">
              Email
            </label>
            <input
              id="email"
              name="email"
              type="email"
              required
              className="input input-bordered w-full bg-base-200 sm:w-48"
            />
          </fieldset>
          <fieldset className="fieldset">
            <label className="fieldset-legend" htmlFor="phone">
              Phone
            </label>
            <input id="phone" name="phone" type="tel" className="input input-bordered w-full bg-base-200 sm:w-36" />
          </fieldset>
          <div className="grid grid-cols-2 gap-3 sm:contents">
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="invite-role">
                Role
              </label>
              <select
                id="invite-role"
                name="role"
                defaultValue="member"
                className="select select-bordered w-full bg-base-200 sm:w-32"
              >
                {ROLES.map((role) => (
                  <option key={role} value={role}>
                    {role.charAt(0).toUpperCase() + role.slice(1)}
                  </option>
                ))}
              </select>
            </fieldset>
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="invite-status">
                Status
              </label>
              <select
                id="invite-status"
                name="status"
                defaultValue="active"
                className="select select-bordered w-full bg-base-200 sm:w-32"
              >
                {STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {status.charAt(0).toUpperCase() + status.slice(1)}
                  </option>
                ))}
              </select>
            </fieldset>
          </div>
          <div className="flex items-center gap-4 sm:contents">
            <fieldset className="fieldset">
              <label className="flex cursor-pointer items-center gap-2">
                <input type="checkbox" name="virgin_burner" className="checkbox checkbox-sm" />
                <span className="label-text">Virgin Burner</span>
              </label>
            </fieldset>
            <fieldset className="fieldset">
              <label className="flex cursor-pointer items-center gap-2">
                <input type="checkbox" name="send_invite" defaultChecked className="checkbox checkbox-sm" />
                <span className="label-text">Send invite email</span>
              </label>
            </fieldset>
          </div>
          <button type="submit" className="btn btn-primary w-full sm:w-auto" disabled={loading}>
            {loading ? "Adding..." : "Add Member"}
          </button>
        </form>
        {error && <p className="mt-2 text-error text-sm">{error}</p>}
      </div>
    </div>
  );
}
