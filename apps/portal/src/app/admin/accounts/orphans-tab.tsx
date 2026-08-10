"use client";

import { useEffect, useRef, useState } from "react";

import { useRouter } from "next/navigation";

import { logError } from "@playa-os/portal-infra/errors/logger";
import { Button } from "@playaos/ui-kit";

import type { OrphanProfile } from "./get-orphans";

interface OrphansTabActions {
  deleteProfiles: (profileIds: string[]) => Promise<{ deleted: number }>;
  sendOrphanInvite: (profileId: string) => Promise<{ invited: true }>;
}

interface OrphansTabProps {
  orphans: OrphanProfile[];
  actions: OrphansTabActions;
}

export function OrphansTab({ orphans, actions }: OrphansTabProps) {
  const router = useRouter();
  const confirmRef = useRef<HTMLDialogElement>(null);
  const selectAllMobileRef = useRef<HTMLInputElement>(null);
  const selectAllDesktopRef = useRef<HTMLInputElement>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const currentIds = new Set(orphans.map((o) => o.id));
  const validSelected = new Set([...selected].filter((id) => currentIds.has(id)));
  const allSelected = validSelected.size === orphans.length && orphans.length > 0;
  const someSelected = validSelected.size > 0;

  // Sync indeterminate state on both "select all" checkboxes (mobile + desktop)
  useEffect(() => {
    const indeterminate = someSelected && !allSelected;
    for (const ref of [selectAllMobileRef, selectAllDesktopRef]) {
      if (ref.current) {
        ref.current.indeterminate = indeterminate;
      }
    }
  }, [someSelected, allSelected]);

  if (orphans.length === 0) {
    return (
      <div className="rounded-lg border border-dashed p-8 text-center text-base-content/60 text-sm">
        No orphaned profiles found.
      </div>
    );
  }

  function toggleAll(checked: boolean) {
    setSelected(checked ? new Set(orphans.map((o) => o.id)) : new Set());
  }

  function toggleOne(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

  async function handleDelete() {
    setDeleting(true);
    setDeleteError(null);
    confirmRef.current?.close();
    try {
      await actions.deleteProfiles([...validSelected]);
      setSelected(new Set());
      router.refresh();
    } catch (err) {
      logError(err, { action: "orphansTab.deleteProfiles" });
      setDeleteError("Failed to delete profiles. Please try again.");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <>
      {deleteError && (
        <div className="alert alert-error mb-3 text-sm">
          <span>{deleteError}</span>
        </div>
      )}

      <div className="mb-3 flex items-center gap-3">
        <span className="text-base-content/60 text-sm">
          {orphans.length} orphaned {orphans.length === 1 ? "profile" : "profiles"} — never signed in
        </span>
        {someSelected && (
          <Button variant="error" size="sm" disabled={deleting} onClick={() => confirmRef.current?.showModal()}>
            {deleting ? <span className="loading loading-spinner loading-xs" /> : null}
            Delete {validSelected.size}
          </Button>
        )}
      </div>

      {/* Mobile: card layout */}
      <div className="space-y-3 md:hidden">
        <label className="flex cursor-pointer items-center gap-2 px-1">
          <input
            ref={selectAllMobileRef}
            type="checkbox"
            className="checkbox checkbox-sm"
            checked={allSelected}
            onChange={(e) => toggleAll(e.target.checked)}
            aria-label="Select all orphaned profiles"
          />
          <span className="text-base-content/60 text-sm">Select all</span>
        </label>
        {orphans.map((orphan) => {
          const emailLabel = orphan.email ?? "account with no email";
          return (
            <div
              key={orphan.id}
              className={`rounded-lg border p-3 ${selected.has(orphan.id) ? "border-error bg-error/5" : "border-base-300 bg-base-100"}`}
            >
              <div className="flex items-start gap-3">
                <input
                  type="checkbox"
                  className="checkbox checkbox-sm mt-0.5"
                  checked={selected.has(orphan.id)}
                  onChange={() => toggleOne(orphan.id)}
                  aria-label={`Select ${emailLabel}`}
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm">{orphan.email ?? "No email on file"}</div>
                  <div className="mt-1 flex flex-wrap gap-2 text-base-content/50 text-xs">
                    <span>
                      Invite: {orphan.invitedAt ? new Date(orphan.invitedAt).toLocaleDateString() : "Not sent"}
                    </span>
                    <span>&middot;</span>
                    <span>Created: {orphan.createdAt ? new Date(orphan.createdAt).toLocaleDateString() : "—"}</span>
                  </div>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <InviteSingleButton
                    orphanId={orphan.id}
                    alreadyInvited={Boolean(orphan.invitedAt)}
                    onInvited={() => router.refresh()}
                    sendInviteAction={actions.sendOrphanInvite}
                  />
                  <DeleteSingleButton
                    orphanId={orphan.id}
                    onDeleted={() => {
                      setSelected((prev) => {
                        const next = new Set(prev);
                        next.delete(orphan.id);
                        return next;
                      });
                      router.refresh();
                    }}
                    deleteProfilesAction={actions.deleteProfiles}
                  />
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Desktop: table layout */}
      <div className="hidden overflow-x-auto rounded-lg border md:block">
        <table className="table-sm table">
          <thead>
            <tr>
              <th>
                <input
                  ref={selectAllDesktopRef}
                  type="checkbox"
                  className="checkbox checkbox-sm"
                  checked={allSelected}
                  onChange={(e) => toggleAll(e.target.checked)}
                  aria-label="Select all orphaned profiles"
                />
              </th>
              <th>Email</th>
              <th>Invite</th>
              <th>Created</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {orphans.map((orphan) => (
              <tr key={orphan.id} className={selected.has(orphan.id) ? "bg-error/5" : ""}>
                <td>
                  <input
                    type="checkbox"
                    className="checkbox checkbox-sm"
                    checked={selected.has(orphan.id)}
                    onChange={() => toggleOne(orphan.id)}
                    aria-label={`Select ${orphan.email ?? "account with no email"}`}
                  />
                </td>
                <td className="text-base-content/70">{orphan.email ?? "No email on file"}</td>
                <td className="text-base-content/50 text-xs">
                  {orphan.invitedAt ? new Date(orphan.invitedAt).toLocaleDateString() : "Not sent"}
                </td>
                <td className="text-base-content/50 text-xs">
                  {orphan.createdAt ? new Date(orphan.createdAt).toLocaleDateString() : "—"}
                </td>
                <td>
                  <div className="flex items-center justify-end gap-2">
                    <InviteSingleButton
                      orphanId={orphan.id}
                      alreadyInvited={Boolean(orphan.invitedAt)}
                      onInvited={() => router.refresh()}
                      sendInviteAction={actions.sendOrphanInvite}
                    />
                    <DeleteSingleButton
                      orphanId={orphan.id}
                      onDeleted={() => {
                        setSelected((prev) => {
                          const next = new Set(prev);
                          next.delete(orphan.id);
                          return next;
                        });
                        router.refresh();
                      }}
                      deleteProfilesAction={actions.deleteProfiles}
                    />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Bulk delete confirmation dialog */}
      <dialog ref={confirmRef} className="modal" aria-modal="true" aria-labelledby="bulk-delete-title">
        <div className="modal-box">
          <h3 id="bulk-delete-title" className="mb-2 font-bold text-lg">
            Delete {validSelected.size} profiles?
          </h3>
          <p className="text-base-content/70 text-sm">
            These profiles have never signed in. This action is permanent and cannot be undone.
          </p>
          <div className="modal-action">
            <form method="dialog">
              <Button variant="ghost" size="sm" type="submit">
                Cancel
              </Button>
            </form>
            <Button variant="error" size="sm" onClick={handleDelete}>
              Delete permanently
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

function InviteSingleButton({
  orphanId,
  alreadyInvited,
  onInvited,
  sendInviteAction,
}: {
  orphanId: string;
  alreadyInvited: boolean;
  onInvited: () => void;
  sendInviteAction: (profileId: string) => Promise<{ invited: true }>;
}) {
  const [inviting, setInviting] = useState(false);
  const [optimisticInvited, setOptimisticInvited] = useState(alreadyInvited);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const isInvited = optimisticInvited || alreadyInvited;

  async function handleInvite() {
    setInviting(true);
    setInviteError(null);
    try {
      await sendInviteAction(orphanId);
      setOptimisticInvited(true);
      onInvited();
    } catch (err) {
      logError(err, { action: "orphansTab.sendInvite" });
      setInviteError("Failed to send invite. Please try again.");
    } finally {
      setInviting(false);
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <Button variant="ghost" size="xs" loading={inviting || isInvited} onClick={handleInvite}>
        {inviting ? <span className="loading loading-spinner loading-xs" /> : isInvited ? "Invited" : "Send invite"}
      </Button>
      {inviteError && <div className="text-error text-xs">{inviteError}</div>}
    </div>
  );
}

function DeleteSingleButton({
  orphanId,
  onDeleted,
  deleteProfilesAction,
}: {
  orphanId: string;
  onDeleted: () => void;
  deleteProfilesAction: (profileIds: string[]) => Promise<{ deleted: number }>;
}) {
  const confirmRef = useRef<HTMLDialogElement>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  async function handleDelete() {
    setDeleting(true);
    setDeleteError(null);
    confirmRef.current?.close();
    try {
      await deleteProfilesAction([orphanId]);
      onDeleted();
    } catch (err) {
      logError(err, { action: "orphansTab.deleteProfile" });
      setDeleteError("Failed to delete. Please try again.");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <>
      {deleteError && <div className="alert alert-error mt-1 text-xs">{deleteError}</div>}
      <Button
        variant="ghost"
        size="xs"
        className="text-error"
        disabled={deleting}
        onClick={() => confirmRef.current?.showModal()}
      >
        {deleting ? <span className="loading loading-spinner loading-xs" /> : "Delete"}
      </Button>
      <dialog ref={confirmRef} className="modal" aria-modal="true" aria-label="Confirm delete profile">
        <div className="modal-box">
          <h3 className="mb-2 font-bold text-lg">Delete this profile?</h3>
          <p className="text-base-content/70 text-sm">This action is permanent and cannot be undone.</p>
          <div className="modal-action">
            <form method="dialog">
              <Button variant="ghost" size="sm" type="submit">
                Cancel
              </Button>
            </form>
            <Button variant="error" size="sm" onClick={handleDelete}>
              Delete permanently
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
