"use client";

import type { JSX } from "react";
import { useState } from "react";

import { useRouter } from "next/navigation";

import type { EventDateRange } from "@/app/(portal)/member/profile/components/arrival-departure-section";
import { PhotoUpload } from "@/app/(portal)/member/profile/photo-upload";
import type { Profile } from "@/app/(portal)/member/profile/profile.types";
import { ProfileForm } from "@/app/(portal)/member/profile/profile-form";
import type { ProfileFormData } from "@/app/(portal)/member/profile/profile-form.schema";
import type { AttendanceResponse } from "@/lib/contracts/attendance";
import { ATTENDANCE_RESPONSES } from "@/lib/contracts/attendance";
import { logError } from "@/lib/errors/logger";
import type { Result } from "@/lib/errors/result";

export interface AdminProfileEditorActions {
  updateProfileRole: (profileId: string, role: string) => Promise<AdminProfileMutationResult>;
  updateProfileStatus: (profileId: string, status: string) => Promise<AdminProfileMutationResult>;
  updateAdminRoles: (profileId: string, adminRoles: string[]) => Promise<AdminProfileMutationResult>;
  updateProfileFull: (profileId: string, data: ProfileFormData) => Promise<Result<void>>;
  updateAttendanceResponse: (profileId: string, attendanceResponse: AttendanceResponse | null) => Promise<Result<void>>;
  adminUploadMemberPhoto: (formData: FormData) => Promise<Result<{ url: string }>>;
}

interface AdminProfileMutationResult {
  error?: string;
  success?: boolean;
}

const ROLES = ["admin", "member", "applicant"] as const;
const STATUSES = ["active", "pending", "registered", "rejected", "inactive"] as const;

const ADMIN_ROLE_OPTIONS = [
  { value: "super_admin", label: "Super Admin", description: "Full access to all settings", superOnly: true },
  { value: "finance", label: "Finance", description: "Payments, budget, vendors", superOnly: false },
  { value: "operations", label: "Operations", description: "Inventory, logistics", superOnly: false },
  { value: "membership", label: "Membership", description: "Applications, members", superOnly: false },
  { value: "scholarship", label: "Scholarship", description: "Scholarship applications", superOnly: false },
] as const;

interface Referrer {
  id: string;
  displayName: string;
  fullName: string | null;
}

interface AdminProfileEditorProps {
  member: Profile;
  gravatarUrl?: string | null;
  currentAttendanceResponse: AttendanceResponse | null;
  currentYear: number;
  referrer: Referrer | null;
  eventDates: EventDateRange | null;
  currentUserIsSuperAdmin: boolean;
  actions: AdminProfileEditorActions;
}

export function AdminProfileEditor({
  member,
  gravatarUrl,
  currentAttendanceResponse,
  currentYear,
  referrer,
  eventDates,
  currentUserIsSuperAdmin,
  actions,
}: AdminProfileEditorProps): JSX.Element {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [roleStatus, setRoleStatus] = useState<{ error?: string; success?: boolean } | null>(null);
  const [selectedRole, setSelectedRole] = useState((member.role as string) || "applicant");
  const [selectedStatus, setSelectedStatus] = useState((member.status as string) || "pending");
  const [selectedAdminRoles, setSelectedAdminRoles] = useState<string[]>((member.admin_roles as string[]) ?? []);
  const [selectedAttendance, setSelectedAttendance] = useState<AttendanceResponse | null>(currentAttendanceResponse);

  const isAdmin = selectedRole === "admin";
  const profileId = member.id as string;

  const handleRoleChange = async (e: React.ChangeEvent<HTMLSelectElement>) => {
    const previousRole = selectedRole;
    const newRole = e.target.value;
    setSelectedRole(newRole);
    setLoading(true);
    setRoleStatus(null);
    try {
      const result = await actions.updateProfileRole(profileId, newRole);
      if (result.error) {
        setSelectedRole(previousRole);
        setRoleStatus({ error: result.error });
        return;
      }

      setRoleStatus({ success: true });
      router.refresh();
    } catch (caughtError: unknown) {
      logError(caughtError, { action: "admin-profile-editor.updateRole", extra: { profileId } });
      setSelectedRole(previousRole);
      setRoleStatus({ error: "Failed to update role." });
    } finally {
      setLoading(false);
    }
  };

  const handleStatusChange = async (e: React.ChangeEvent<HTMLSelectElement>) => {
    const previousStatus = selectedStatus;
    const newStatus = e.target.value;
    setSelectedStatus(newStatus);
    setLoading(true);
    setRoleStatus(null);
    try {
      const result = await actions.updateProfileStatus(profileId, newStatus);
      if (result.error) {
        setSelectedStatus(previousStatus);
        setRoleStatus({ error: result.error });
        return;
      }

      setRoleStatus({ success: true });
      router.refresh();
    } catch (caughtError: unknown) {
      logError(caughtError, { action: "admin-profile-editor.updateStatus", extra: { profileId } });
      setSelectedStatus(previousStatus);
      setRoleStatus({ error: "Failed to update status." });
    } finally {
      setLoading(false);
    }
  };

  const handleAdminRoleToggle = async (roleValue: string) => {
    const previousRoles = selectedAdminRoles;
    const newRoles = previousRoles.includes(roleValue)
      ? previousRoles.filter((r) => r !== roleValue)
      : [...previousRoles, roleValue];

    setSelectedAdminRoles(newRoles);
    setLoading(true);
    setRoleStatus(null);

    try {
      const result = await actions.updateAdminRoles(profileId, newRoles);
      if (result.error) {
        setSelectedAdminRoles(previousRoles);
        setRoleStatus({ error: result.error });
        return;
      }

      setRoleStatus({ success: true });
      router.refresh();
    } catch (caughtError: unknown) {
      logError(caughtError, { action: "admin-profile-editor.updateAdminRoles", extra: { profileId } });
      setSelectedAdminRoles(previousRoles);
      setRoleStatus({ error: "Failed to update admin roles." });
    } finally {
      setLoading(false);
    }
  };

  const handleAttendanceChange = async (e: React.ChangeEvent<HTMLSelectElement>) => {
    const previousAttendance = selectedAttendance;
    const raw = e.target.value;
    const newAttendance = raw === "" ? null : (raw as AttendanceResponse);
    setSelectedAttendance(newAttendance);
    setLoading(true);
    setRoleStatus(null);
    try {
      const result = await actions.updateAttendanceResponse(profileId, newAttendance);
      if (!result.success) {
        setSelectedAttendance(previousAttendance);
        setRoleStatus({ error: result.error });
        return;
      }
      setRoleStatus({ success: true });
      router.refresh();
    } catch (caughtError: unknown) {
      logError(caughtError, { action: "admin-profile-editor.updateAttendance", extra: { profileId } });
      setSelectedAttendance(previousAttendance);
      setRoleStatus({ error: "Failed to update attendance." });
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async (data: ProfileFormData) => {
    return actions.updateProfileFull(profileId, data);
  };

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

          <div className="space-y-4 rounded-lg border border-base-300 p-4">
            <h3 className="font-medium text-sm">Role & Status</h3>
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
                  className="select select-bordered w-full bg-base-200"
                >
                  {STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {status.charAt(0).toUpperCase() + status.slice(1)}
                    </option>
                  ))}
                </select>
              </fieldset>
            </div>
          </div>

          <div className="divider" />

          <div className="space-y-4 rounded-lg border border-base-300 p-4">
            <h3 className="font-medium text-sm">Attendance ({currentYear})</h3>
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="admin-attendance">
                Attendance Response
              </label>
              <select
                id="admin-attendance"
                value={selectedAttendance ?? ""}
                onChange={handleAttendanceChange}
                disabled={loading}
                className="select select-bordered w-full bg-base-200"
              >
                <option value="">Not set</option>
                {ATTENDANCE_RESPONSES.map((r) => (
                  <option key={r} value={r}>
                    {r
                      .split("_")
                      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
                      .join(" ")}
                  </option>
                ))}
              </select>
            </fieldset>
          </div>

          {isAdmin && (
            <>
              <div className="divider" />
              <div className="space-y-4 rounded-lg border border-base-300 p-4">
                <h3 className="font-medium text-sm">Admin Permissions</h3>
                <div className="space-y-2">
                  {ADMIN_ROLE_OPTIONS.filter((o) => !o.superOnly || currentUserIsSuperAdmin).map((option) => (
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
              </div>
            </>
          )}
        </div>
      </div>

      {/* Reused ProfileForm with admin save action. */}
      <div className="card mb-6 bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">Profile Photo</h2>
          <div className="flex justify-center">
            <PhotoUpload
              subjectKey={member.id}
              currentPhotoUrl={member.profile_photo_path}
              gravatarUrl={gravatarUrl}
              name={member.name}
              actions={{ uploadPhoto: actions.adminUploadMemberPhoto }}
            />
          </div>
        </div>
      </div>

      <ProfileForm member={member} initialReferrer={referrer} onSave={handleSave} eventDates={eventDates} />
    </div>
  );
}
