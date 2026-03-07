"use client";

import { useState } from "react";

import { useRouter } from "next/navigation";

import type { ProfileFormData } from "@/app/(portal)/member/profile/actions";
import { ProfileForm } from "@/app/(portal)/member/profile/profile-form";

import { updateAdminRoles, updateProfileFull, updateProfileRole, updateProfileStatus } from "../actions";

const ROLES = ["super_admin", "admin", "member", "applicant"] as const;
const STATUSES = ["active", "approved", "pending", "registered", "rejected", "inactive"] as const;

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

interface AdminProfileEditorProps {
  member: Record<string, unknown>;
  referrer: Referrer | null;
}

export function AdminProfileEditor({ member, referrer }: AdminProfileEditorProps) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [roleStatus, setRoleStatus] = useState<{ error?: string; success?: boolean } | null>(null);
  const [selectedRole, setSelectedRole] = useState((member.role as string) || "applicant");
  const [selectedStatus, setSelectedStatus] = useState((member.status as string) || "pending");
  const [selectedAdminRoles, setSelectedAdminRoles] = useState<string[]>((member.admin_roles as string[]) ?? []);

  const isAdminOrSuperAdmin = selectedRole === "admin" || selectedRole === "super_admin";
  const profileId = member.id as string;

  async function handleRoleChange(e: React.ChangeEvent<HTMLSelectElement>) {
    const newRole = e.target.value;
    setSelectedRole(newRole);
    setLoading(true);
    setRoleStatus(null);
    const result = await updateProfileRole(profileId, newRole);
    setLoading(false);
    if (result.error) {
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
    const result = await updateProfileStatus(profileId, newStatus);
    setLoading(false);
    if (result.error) {
      setRoleStatus({ error: result.error });
    } else {
      setRoleStatus({ success: true });
      router.refresh();
    }
  }

  async function handleAdminRoleToggle(roleValue: string) {
    const newRoles = selectedAdminRoles.includes(roleValue)
      ? selectedAdminRoles.filter((r) => r !== roleValue)
      : [...selectedAdminRoles, roleValue];

    setSelectedAdminRoles(newRoles);
    setLoading(true);
    await updateAdminRoles(profileId, newRoles);
    setLoading(false);
    router.refresh();
  }

  async function handleSave(data: ProfileFormData) {
    const result = await updateProfileFull(profileId, data);
    // Bridge Result<void> to the shape ProfileForm expects
    if (result.success) {
      return { success: true };
    }
    return { error: result.error };
  }

  return (
    <div className="space-y-6">
      {/* Admin-only fields */}
      <div className="card border border-base-300 bg-base-100 shadow-sm">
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
                className="select select-bordered w-full"
              >
                {ROLES.map((role) => (
                  <option key={role} value={role}>
                    {role
                      .split("_")
                      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
                      .join(" ")}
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
                className="select select-bordered w-full"
              >
                {STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {status.charAt(0).toUpperCase() + status.slice(1)}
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
      <ProfileForm member={member as never} initialReferrer={referrer} onSave={handleSave} />
    </div>
  );
}
