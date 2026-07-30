"use client";

import { useRef, useState } from "react";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { Button } from "@playaos/ui-kit";
import { useQueryClient } from "@tanstack/react-query";
import { Eye, Mail, MoreHorizontal, Pencil, Trash2 } from "lucide-react";

import { deleteProfile, updateAdminRoles, updateProfile, updateProfileRole, updateProfileStatus } from "./actions";
import { resendInviteToMember, sendInviteToMember } from "./import-actions";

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
  { value: "finance", label: "Finance", description: "Payments, budget, vendors" },
  { value: "operations", label: "Operations", description: "Inventory, logistics" },
  { value: "membership", label: "Membership", description: "Applications, members" },
] as const;

interface ProfileActionsProps {
  member: Profile; // Keep prop name for compatibility with page.tsx
  roles: string[];
  statuses: string[];
}

export function MemberActions({ member, roles, statuses }: ProfileActionsProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const editModalRef = useRef<HTMLDialogElement>(null);
  const deleteModalRef = useRef<HTMLDialogElement>(null);
  const [loading, setLoading] = useState(false);
  const [selectedAdminRoles, setSelectedAdminRoles] = useState<string[]>(member.admin_roles ?? []);
  const [editName, setEditName] = useState(member.name ?? "");
  const [editPhone, setEditPhone] = useState(member.phone ?? "");
  const [inviting, setInviting] = useState(false);
  const [resending, setResending] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const isAdminOrSuperAdmin = member.role === "admin" || member.role === "super_admin";
  const notInvited = member.invited_at === null || member.invited_at === undefined;

  function openEditModal() {
    setEditName(member.name ?? "");
    setEditPhone(member.phone ?? "");
    // Clear a failure from a previous attempt. Without this, a save that errored leaves its
    // message rendered above the actions menu and it reappears the next time this is opened.
    setActionError(null);
    editModalRef.current?.showModal();
  }

  async function handleRoleChange(e: React.ChangeEvent<HTMLSelectElement>) {
    setLoading(true);
    setActionError(null);
    const result = await updateProfileRole(member.id, e.target.value);
    setLoading(false);
    if (!result.success) {
      setActionError(result.error);
      return;
    }
    queryClient.invalidateQueries({ queryKey: ["admin", "members"] });
  }

  async function handleStatusChange(e: React.ChangeEvent<HTMLSelectElement>) {
    setLoading(true);
    setActionError(null);
    const result = await updateProfileStatus(member.id, e.target.value);
    setLoading(false);
    if (!result.success) {
      setActionError(result.error);
      return;
    }
    queryClient.invalidateQueries({ queryKey: ["admin", "members"] });
  }

  async function handleAdminRoleToggle(roleValue: string) {
    const newRoles = selectedAdminRoles.includes(roleValue)
      ? selectedAdminRoles.filter((r) => r !== roleValue)
      : [...selectedAdminRoles, roleValue];

    setSelectedAdminRoles(newRoles);
    setLoading(true);
    setActionError(null);
    const result = await updateAdminRoles(member.id, newRoles);
    setLoading(false);
    if (!result.success) {
      setSelectedAdminRoles(selectedAdminRoles);
      setActionError(result.error);
      return;
    }
    queryClient.invalidateQueries({ queryKey: ["admin", "members"] });
  }

  async function handleSaveProfile() {
    setLoading(true);
    // Matches handleRoleChange / handleAdminRoleToggle / handleDelete, which all reset this
    // first. Omitting it here meant a retry rendered the previous failure until it was replaced.
    setActionError(null);
    const trimmedName = editName.trim() || member.name || "";
    const spaceIndex = trimmedName.indexOf(" ");
    const firstName = spaceIndex > 0 ? trimmedName.slice(0, spaceIndex) : trimmedName;
    const lastName = spaceIndex > 0 ? trimmedName.slice(spaceIndex + 1) : "";
    const result = await updateProfile(member.id, {
      first_name: firstName,
      last_name: lastName,
      phone: editPhone.trim() || null,
    });
    setLoading(false);
    if (result.success) {
      // Close on success, the way handleDelete already does. Leaving it open gave the admin no
      // signal that the save landed, over data that was refreshing underneath them — and a
      // second click fired a duplicate mutation.
      editModalRef.current?.close();
      queryClient.invalidateQueries({ queryKey: ["admin", "members"] });
      router.refresh();
    } else {
      setActionError(result.error);
    }
  }

  async function handleDelete() {
    setLoading(true);
    setActionError(null);
    const result = await deleteProfile(member.id);
    setLoading(false);
    if (!result.success) {
      setActionError(result.error);
      return;
    }
    queryClient.invalidateQueries({ queryKey: ["admin", "members"] });
    deleteModalRef.current?.close();
  }

  async function handleSendInvite() {
    setInviting(true);
    setActionError(null);
    const result = await sendInviteToMember(member.id);
    setInviting(false);
    if (!result.success) {
      setActionError(result.error ?? "Failed to send invite");
      return;
    }
    queryClient.invalidateQueries({ queryKey: ["admin", "members"] });
    router.refresh();
  }

  async function handleResendInvite() {
    setResending(true);
    setActionError(null);
    const result = await resendInviteToMember(member.id);
    setResending(false);
    if (!result.success) {
      setActionError(result.error ?? "Failed to resend invite");
      return;
    }
    queryClient.invalidateQueries({ queryKey: ["admin", "members"] });
    router.refresh();
  }

  return (
    <>
      {actionError && (
        <div className="alert alert-error mb-2 text-sm">
          <span>{actionError}</span>
        </div>
      )}

      {/* Dropdown Menu */}
      <div className="dropdown dropdown-end">
        <Button variant="ghost" size="sm" className="btn-square" tabIndex={0}>
          <MoreHorizontal className="h-4 w-4" />
          <span className="sr-only">Actions</span>
        </Button>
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
          {notInvited && (
            <li>
              <button type="button" onClick={handleSendInvite} disabled={inviting}>
                <Mail className="h-4 w-4" />
                {inviting ? "Sending..." : "Send Invite"}
              </button>
            </li>
          )}
          {!notInvited && (
            <li>
              <button type="button" onClick={handleResendInvite} disabled={resending}>
                <Mail className="h-4 w-4" />
                {resending ? "Sending..." : "Resend Invite"}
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
                {member.email ?? "No email on file"}
              </p>
            </fieldset>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="edit-role">
                Role
              </label>
              <select
                id="edit-role"
                defaultValue={member.role || "applicant"}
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
            ) : (
              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor="edit-status">
                  Status
                </label>
                <select
                  id="edit-status"
                  defaultValue={member.status || "pending"}
                  onChange={handleStatusChange}
                  disabled={loading}
                  className="select select-bordered w-full bg-base-200"
                >
                  {statuses.map((status) => (
                    <option key={status} value={status}>
                      {status.charAt(0).toUpperCase() + status.slice(1)}
                    </option>
                  ))}
                </select>
              </fieldset>
            )}
          </div>
          <div className="modal-action">
            <Button variant="primary" loading={loading} onClick={handleSaveProfile}>
              {loading ? "Saving..." : "Save profile"}
            </Button>
            <form method="dialog">
              <Button type="submit">Close</Button>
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
              <Button variant="ghost" type="submit">
                Cancel
              </Button>
            </form>
            <Button variant="error" loading={loading} onClick={handleDelete}>
              {loading ? "Deleting..." : "Delete"}
            </Button>
          </div>
        </div>
        <form method="dialog" className="modal-backdrop">
          <button type="submit">close</button>
        </form>
      </dialog>
    </>
  );
}
