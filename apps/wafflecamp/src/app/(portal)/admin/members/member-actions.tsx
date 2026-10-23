"use client";

import { useRef, useState } from "react";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { useQueryClient } from "@tanstack/react-query";
import { Eye, Mail, MoreHorizontal, Pencil, Trash2 } from "lucide-react";

import type { Result } from "@/lib/errors/result";

import { getStatusLabel } from "./member-badges";

interface Profile {
  id: string;
  name: string | null;
  email: string;
  phone: string | null;
  role: string | null;
  status: string | null;
  admin_roles?: string[] | null;
  invited_at?: string | null;
}

const ADMIN_ROLE_OPTIONS = [
  { value: "super_admin", label: "Super Admin", description: "Full access to all settings", superOnly: true },
  { value: "finance", label: "Finance", description: "Payments, budget, vendors", superOnly: false },
  { value: "operations", label: "Operations", description: "Inventory, logistics", superOnly: false },
  { value: "membership", label: "Membership", description: "Applications, members", superOnly: false },
  { value: "scholarship", label: "Scholarship", description: "Scholarship applications", superOnly: false },
] as const;

type MemberActionResult = { success: true } | { success?: false; error?: string };

export interface MemberActionsCallbacks {
  updateProfileRole: (id: string, role: string) => Promise<MemberActionResult>;
  updateProfileStatus: (id: string, status: string) => Promise<MemberActionResult>;
  updateAdminRoles: (id: string, roles: string[]) => Promise<MemberActionResult>;
  updateProfile: (
    id: string,
    data: { first_name?: string; last_name?: string; phone?: string | null },
  ) => Promise<MemberActionResult>;
  deleteProfile: (id: string) => Promise<MemberActionResult>;
  sendInviteToMember: (id: string) => Promise<Result<void>>;
}

interface ProfileActionsProps {
  member: Profile;
  roles: string[];
  statuses: string[];
  currentUserIsSuperAdmin: boolean;
  actions: MemberActionsCallbacks;
}

export function MemberActions({ member, roles, statuses, currentUserIsSuperAdmin, actions }: ProfileActionsProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const editModalRef = useRef<HTMLDialogElement>(null);
  const deleteModalRef = useRef<HTMLDialogElement>(null);
  const [loading, setLoading] = useState(false);
  const [selectedAdminRoles, setSelectedAdminRoles] = useState<string[]>(member.admin_roles ?? []);
  const [editName, setEditName] = useState(member.name ?? "");
  const [editPhone, setEditPhone] = useState(member.phone ?? "");
  const [inviting, setInviting] = useState(false);
  const [selectedRole, setSelectedRole] = useState(member.role || "applicant");
  const [selectedStatus, setSelectedStatus] = useState(member.status || "pending");

  const isAdminOrSuperAdmin = selectedRole === "admin";
  const canInvite = member.invited_at === null || member.invited_at === undefined;

  function openEditModal() {
    setEditName(member.name ?? "");
    setEditPhone(member.phone ?? "");
    editModalRef.current?.showModal();
  }

  async function handleRoleChange(e: React.ChangeEvent<HTMLSelectElement>) {
    const newRole = e.target.value;
    const previousRole = selectedRole;
    setSelectedRole(newRole);
    setLoading(true);
    try {
      const result = await actions.updateProfileRole(member.id, newRole);
      if (result.success) {
        queryClient.invalidateQueries({ queryKey: ["admin", "members"] });
      } else {
        setSelectedRole(previousRole);
      }
    } catch {
      setSelectedRole(previousRole);
    } finally {
      setLoading(false);
    }
  }

  async function handleStatusChange(e: React.ChangeEvent<HTMLSelectElement>) {
    const newStatus = e.target.value;
    const previousStatus = selectedStatus;
    setSelectedStatus(newStatus);
    setLoading(true);
    try {
      const result = await actions.updateProfileStatus(member.id, newStatus);
      if (result.success) {
        queryClient.invalidateQueries({ queryKey: ["admin", "members"] });
      } else {
        setSelectedStatus(previousStatus);
      }
    } catch {
      setSelectedStatus(previousStatus);
    } finally {
      setLoading(false);
    }
  }

  async function handleAdminRoleToggle(roleValue: string) {
    const previousRoles = selectedAdminRoles;
    const newRoles = selectedAdminRoles.includes(roleValue)
      ? selectedAdminRoles.filter((r) => r !== roleValue)
      : [...selectedAdminRoles, roleValue];

    setSelectedAdminRoles(newRoles);
    setLoading(true);
    try {
      const result = await actions.updateAdminRoles(member.id, newRoles);
      if (result.success) {
        queryClient.invalidateQueries({ queryKey: ["admin", "members"] });
      } else {
        setSelectedAdminRoles(previousRoles);
      }
    } catch {
      setSelectedAdminRoles(previousRoles);
    } finally {
      setLoading(false);
    }
  }

  async function handleSaveProfile() {
    setLoading(true);
    try {
      const trimmedName = editName.trim() || member.name || "";
      const spaceIndex = trimmedName.indexOf(" ");
      const firstName = spaceIndex > 0 ? trimmedName.slice(0, spaceIndex) : trimmedName;
      const lastName = spaceIndex > 0 ? trimmedName.slice(spaceIndex + 1) : "";
      const result = await actions.updateProfile(member.id, {
        first_name: firstName,
        last_name: lastName,
        phone: editPhone.trim() || null,
      });
      if (result.success) {
        queryClient.invalidateQueries({ queryKey: ["admin", "members"] });
        router.refresh();
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleDelete() {
    setLoading(true);
    try {
      const result = await actions.deleteProfile(member.id);
      if (result.success) {
        queryClient.invalidateQueries({ queryKey: ["admin", "members"] });
        deleteModalRef.current?.close();
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleSendInvite() {
    setInviting(true);
    try {
      const result = await actions.sendInviteToMember(member.id);
      if (result.success) {
        queryClient.invalidateQueries({ queryKey: ["admin", "members"] });
        router.refresh();
      }
    } finally {
      setInviting(false);
    }
  }

  return (
    <>
      {/* Dropdown Menu */}
      <div className="dropdown dropdown-end">
        <button type="button" tabIndex={0} className="btn btn-ghost btn-sm btn-square">
          <MoreHorizontal className="h-4 w-4" />
          <span className="sr-only">Actions</span>
        </button>
        <ul className="dropdown-content menu z-[60] w-40 rounded-box bg-base-100 p-2 shadow">
          <li>
            <Link href={`/admin/members/${member.id}`}>
              <Eye className="h-4 w-4" />
              View Profile
            </Link>
          </li>
          <li>
            <button type="button" onClick={openEditModal}>
              <Pencil className="h-4 w-4" />
              Edit
            </button>
          </li>
          {canInvite && (
            <li>
              <button type="button" onClick={handleSendInvite} disabled={inviting}>
                <Mail className="h-4 w-4" />
                {inviting ? "Sending..." : "Send Invite"}
              </button>
            </li>
          )}
          <li>
            <button type="button" onClick={() => deleteModalRef.current?.showModal()} className="text-error">
              <Trash2 className="h-4 w-4" />
              Delete
            </button>
          </li>
        </ul>
      </div>

      {/* Edit Modal */}
      <dialog ref={editModalRef} className="modal">
        <div className="modal-box">
          <h3 className="font-bold text-lg">Edit profile</h3>
          <div className="space-y-4 py-4">
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="edit-name">
                Name
              </label>
              <input
                id="edit-name"
                type="text"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                disabled={loading}
                className="input input-bordered w-full bg-base-200"
              />
            </fieldset>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="edit-phone">
                Phone
              </label>
              <input
                id="edit-phone"
                type="tel"
                value={editPhone}
                onChange={(e) => setEditPhone(e.target.value)}
                disabled={loading}
                className="input input-bordered w-full bg-base-200"
              />
            </fieldset>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="edit-email-display">
                Email
              </label>
              <p id="edit-email-display" className="text-base-content/60 text-sm">
                {member.email}
              </p>
            </fieldset>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="edit-role">
                Role
              </label>
              <select
                id="edit-role"
                value={selectedRole}
                onChange={handleRoleChange}
                disabled={loading}
                className="select select-bordered w-full bg-base-200"
              >
                {roles.map((role) => (
                  <option key={role} value={role}>
                    {role.charAt(0).toUpperCase() + role.slice(1)}
                  </option>
                ))}
              </select>
            </fieldset>

            {isAdminOrSuperAdmin ? (
              <fieldset className="fieldset" aria-label="Admin Permissions">
                <legend className="fieldset-legend">Admin Permissions</legend>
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
              </fieldset>
            ) : (
              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor="edit-status">
                  Status
                </label>
                <select
                  id="edit-status"
                  value={selectedStatus}
                  onChange={handleStatusChange}
                  disabled={loading}
                  className="select select-bordered w-full bg-base-200"
                >
                  {statuses.map((status) => (
                    <option key={status} value={status}>
                      {getStatusLabel(status)}
                    </option>
                  ))}
                </select>
              </fieldset>
            )}
          </div>
          <div className="modal-action">
            <button type="button" onClick={handleSaveProfile} disabled={loading} className="btn btn-primary">
              {loading ? "Saving..." : "Save profile"}
            </button>
            <form method="dialog">
              <button type="submit" className="btn">
                Close
              </button>
            </form>
          </div>
        </div>
        <form method="dialog" className="modal-backdrop">
          <button type="submit">close</button>
        </form>
      </dialog>

      {/* Delete Confirmation Modal */}
      <dialog ref={deleteModalRef} className="modal">
        <div className="modal-box">
          <h3 className="font-bold text-lg">Delete {member.name}?</h3>
          <p className="py-4 text-base-content/60">
            This will permanently delete this user and all their associated data (applications, shift signups, etc.).
            This action cannot be undone.
          </p>
          <div className="modal-action">
            <form method="dialog">
              <button type="submit" className="btn btn-ghost">
                Cancel
              </button>
            </form>
            <button type="button" onClick={handleDelete} disabled={loading} className="btn btn-error">
              {loading ? "Deleting..." : "Delete"}
            </button>
          </div>
        </div>
        <form method="dialog" className="modal-backdrop">
          <button type="submit">close</button>
        </form>
      </dialog>
    </>
  );
}
