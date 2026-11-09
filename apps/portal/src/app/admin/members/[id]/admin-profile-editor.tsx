"use client";

import { useState } from "react";

import { useRouter } from "next/navigation";

import type { Result } from "@playa-os/portal-infra/errors/result";

import type { ProfileFormData } from "@/app/member/profile/actions";
import { ProfileForm } from "@/app/member/profile/profile-form";

import { ASSIGNABLE_STATUSES, getRoleLabel, getStatusLabel } from "../member-status";

const ROLES = ["super_admin", "admin", "member"] as const;
type AssignableRole = (typeof ROLES)[number];

function isAssignableRole(role: unknown): role is AssignableRole {
  return typeof role === "string" && ROLES.includes(role as AssignableRole);
}

const ADMIN_ROLE_OPTIONS = [
  { value: "finance", label: "Finance", description: "Payments, budget, vendors" },
  { value: "operations", label: "Operations", description: "Inventory, logistics" },
  { value: "membership", label: "Membership", description: "Applications, members" },
] as const;

interface Referrer {
  id: string;
  displayName: string;
  fullName: string | null;
}

export interface AdminProfileEditorActions {
  updateProfileRole: (profileId: string, role: string) => Promise<Result<void>>;
  updateProfileStatus: (profileId: string, status: string) => Promise<Result<void>>;
  updateAdminRoles: (profileId: string, adminRoles: string[]) => Promise<Result<void>>;
  updateProfileFull: (profileId: string, data: ProfileFormData) => Promise<Result<void>>;
}

interface AdminProfileEditorProps {
  member: Record<string, unknown>;
  referrer: Referrer | null;
  actions: AdminProfileEditorActions;
  /** The rendered scope's year; feeds the profile form's build-week and strike presets. */
  year?: number;
}

export function AdminProfileEditor({ member, referrer, actions, year }: AdminProfileEditorProps) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [roleStatus, setRoleStatus] = useState<{ error?: string; success?: boolean } | null>(null);
  const [selectedRole, setSelectedRole] = useState<AssignableRole>(
    isAssignableRole(member.role) ? member.role : "member",
  );
  // Normalize legacy "approved" → "active" so the <select> value matches an option
  const initialStatus = (member.status as string) === "approved" ? "active" : (member.status as string) || "pending";
  const [selectedStatus, setSelectedStatus] = useState(initialStatus);
  const [selectedAdminRoles, setSelectedAdminRoles] = useState<string[]>((member.adminRoles as string[]) ?? []);

  const isAdminOrSuperAdmin = selectedRole === "admin" || selectedRole === "super_admin";
  const profileId = member.id as string;

  async function handleRoleChange(e: React.ChangeEvent<HTMLSelectElement>) {
    const newRole = e.target.value as AssignableRole;
    setSelectedRole(newRole);
    setLoading(true);
    setRoleStatus(null);
    const result = await actions.updateProfileRole(profileId, newRole);
    setLoading(false);
    if (!result.success) {
      setRoleStatus({ error: result.error });
    } else {
      setRoleStatus({ success: true });
      router.refresh();
    }
  }

  async function handleStatusChange(e: React.ChangeEvent<HTMLSelectElement>) {
    const newStatus = e.target.value;
    setSelectedStatus(newStatus);
    setLoading(true);
    setRoleStatus(null);
    const result = await actions.updateProfileStatus(profileId, newStatus);
    setLoading(false);
    if (!result.success) {
      setRoleStatus({ error: result.error });
    } else {
      setRoleStatus({ success: true });
      router.refresh();
    }
  }

  async function handleAdminRoleToggle(roleValue: string) {
    const previousRoles = [...selectedAdminRoles];
    const newRoles = selectedAdminRoles.includes(roleValue)
      ? selectedAdminRoles.filter((r) => r !== roleValue)
      : [...selectedAdminRoles, roleValue];

    setSelectedAdminRoles(newRoles);
    setLoading(true);
    setRoleStatus(null);
    try {
      const result = await actions.updateAdminRoles(profileId, newRoles);
      if (!result.success) {
        // Revert the optimistic toggle so the checkbox reflects server state
        setSelectedAdminRoles(previousRoles);
        setRoleStatus({ error: result.error });
        return;
      }
      setRoleStatus({ success: true });
      router.refresh();
    } catch {
      // A thrown action (e.g. network/transport failure) never returns a result —
      // revert the optimistic toggle and surface a generic error.
      setSelectedAdminRoles(previousRoles);
      setRoleStatus({ error: "Failed to update admin roles. Please try again." });
    } finally {
      setLoading(false);
    }
  }

  async function handleSave(data: ProfileFormData) {
    return actions.updateProfileFull(profileId, data);
  }

  return (
    <div className="space-y-6">
      {/* Admin-only fields */}
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">Role & Status</h2>

          {roleStatus?.error && (
            <div role="alert" className="alert alert-error">
              <span>{roleStatus.error}</span>
            </div>
          )}
          {roleStatus?.success && (
            <div role="alert" className="alert alert-success">
              <span>Updated successfully!</span>
            </div>
          )}

          <div className="grid gap-4 md:grid-cols-2">
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="admin-role">
                Role
              </label>
              <select
                id="admin-role"
                value={selectedRole}
                onChange={handleRoleChange}
                disabled={loading}
                className="select select-bordered w-full bg-base-200"
              >
                {ROLES.map((role) => (
                  <option key={role} value={role}>
                    {getRoleLabel(role)}
                  </option>
                ))}
              </select>
            </fieldset>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="admin-status">
                Status
              </label>
              <select
                id="admin-status"
                value={selectedStatus}
                onChange={handleStatusChange}
                disabled={loading}
                className="select select-bordered w-full bg-base-200"
              >
                {ASSIGNABLE_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {getStatusLabel(status)}
                  </option>
                ))}
              </select>
            </fieldset>
          </div>

          {isAdminOrSuperAdmin && (
            <fieldset className="fieldset mt-4" aria-label="Admin Permissions">
              <legend className="fieldset-legend">Admin Permissions</legend>
              <div className="space-y-2">
                {ADMIN_ROLE_OPTIONS.map((option) => (
                  <label key={option.value} className="flex cursor-pointer items-start gap-3">
                    <input
                      type="checkbox"
                      className="checkbox checkbox-primary mt-0.5"
                      checked={selectedAdminRoles.includes(option.value)}
                      onChange={() => handleAdminRoleToggle(option.value)}
                      disabled={loading}
                    />
                    <div>
                      <div className="font-medium">{option.label}</div>
                      <div className="text-base-content/60 text-xs">{option.description}</div>
                    </div>
                  </label>
                ))}
              </div>
            </fieldset>
          )}
        </div>
      </div>

      {/* Reused ProfileForm with admin save action */}
      <ProfileForm member={member as never} initialReferrer={referrer} onSave={handleSave} year={year} />
    </div>
  );
}
