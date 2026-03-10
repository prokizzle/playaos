"use client";

import { useState } from "react";

import { inviteUser } from "./actions";

const ROLES = ["admin", "member", "applicant"] as const;
const STATUSES = ["active", "approved", "pending", "registered", "rejected", "inactive"] as const;

export function InviteUserForm() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(formData: FormData) {
    setLoading(true);
    setError(null);

    const result = await inviteUser(formData);

    if (!result.success) {
      setError(result.error);
    }

    setLoading(false);
  }

  return (
    <div className="rounded-lg border border-base-300 bg-base-100 shadow-sm">
      <div className="border-base-300 border-b p-6">
        <h2 className="font-semibold text-base-content text-lg">Add Member</h2>
      </div>
      <div className="p-6">
        <form action={handleSubmit} className="flex flex-wrap items-end gap-4">
          <fieldset className="fieldset">
            <label className="fieldset-legend" htmlFor="first_name">
              First Name
            </label>
            <input
              id="first_name"
              name="first_name"
              type="text"
              required
              className="input input-bordered w-36 border border-base-300"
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
              className="input input-bordered w-36 border border-base-300"
            />
          </fieldset>
          <fieldset className="fieldset">
            <label className="fieldset-legend" htmlFor="email">
              Email
            </label>
            <input
              id="email"
              name="email"
              type="email"
              required
              className="input input-bordered w-48 border border-base-300"
            />
          </fieldset>
          <fieldset className="fieldset">
            <label className="fieldset-legend" htmlFor="phone">
              Phone
            </label>
            <input id="phone" name="phone" type="tel" className="input input-bordered w-36 border border-base-300" />
          </fieldset>
          <fieldset className="fieldset">
            <label className="fieldset-legend" htmlFor="invite-role">
              Role
            </label>
            <select
              id="invite-role"
              name="role"
              defaultValue="member"
              className="select select-bordered w-32 border border-base-300"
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
              className="select select-bordered w-32 border border-base-300"
            >
              {STATUSES.map((status) => (
                <option key={status} value={status}>
                  {status.charAt(0).toUpperCase() + status.slice(1)}
                </option>
              ))}
            </select>
          </fieldset>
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
          <button type="submit" className="btn btn-primary" disabled={loading}>
            {loading ? "Adding..." : "Add Member"}
          </button>
        </form>
        {error && <p className="mt-2 text-error text-sm">{error}</p>}
      </div>
    </div>
  );
}
