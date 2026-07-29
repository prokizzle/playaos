"use client";

import { useId, useRef, useState } from "react";

import { useRouter } from "next/navigation";

import { logError } from "@playa-os/portal-infra/errors/logger";
import { Button } from "@playaos/ui-kit";

import type { AttentionProfile } from "./get-needs-attention";

const CATEGORY_LABELS: Record<string, string> = {
  "registered-admin": "Registered (admin role — locked out of dashboard)",
  "registered-member": "Registered (member role — never onboarded)",
  "new-user-signed-in": "Placeholder name — signed in but never onboarded",
};

function getCategoryLabel(category: string): string {
  return CATEGORY_LABELS[category] ?? "Needs attention";
}

interface NeedsAttentionTabActions {
  promoteToActive: (profileIds: string[]) => Promise<{ promoted: number }>;
}

interface NeedsAttentionTabProps {
  profiles: AttentionProfile[];
  actions: NeedsAttentionTabActions;
}

export function NeedsAttentionTab({ profiles, actions }: NeedsAttentionTabProps) {
  const router = useRouter();
  const promoteTitleId = `${useId()}-promote-title`;
  const confirmRef = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [promoting, setPromoting] = useState(false);
  const [promoteError, setPromoteError] = useState<string | null>(null);

  if (profiles.length === 0) {
    return (
      <div className="rounded-lg border border-dashed p-8 text-center text-base-content/60 text-sm">
        No profiles need attention.
      </div>
    );
  }

  function toggleAll(checked: boolean) {
    setSelected(checked ? new Set(profiles.map((p) => p.id)) : new Set());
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

  async function handlePromote() {
    setPromoting(true);
    setPromoteError(null);
    try {
      // Filter selected IDs against current profiles to avoid stale references
      const validIds = [...selected].filter((id) => profiles.some((p) => p.id === id));
      if (validIds.length === 0) return;
      await actions.promoteToActive(validIds);
      confirmRef.current?.close();
      setSelected(new Set());
      router.refresh();
    } catch (err) {
      logError(err, { action: "needsAttentionTab.promoteToActive" });
      setPromoteError("Promotion failed. Please try again.");
    } finally {
      setPromoting(false);
    }
  }

  // Intersect selected with current profile IDs so stale selections don't affect header state
  const currentIds = new Set(profiles.map((p) => p.id));
  const validSelected = new Set([...selected].filter((id) => currentIds.has(id)));
  const allSelected = validSelected.size === profiles.length && profiles.length > 0;
  const someSelected = validSelected.size > 0;

  return (
    <>
      <div className="mb-3 flex items-center gap-3">
        <span className="text-base-content/60 text-sm">{profiles.length} profiles need attention</span>
        {someSelected && (
          <Button
            variant="primary"
            size="sm"
            loading={promoting}
            onClick={() => {
              setPromoteError(null);
              confirmRef.current?.showModal();
            }}
          >
            {promoting ? <span className="loading loading-spinner loading-xs" /> : null}
            Promote {selected.size} to active
          </Button>
        )}
      </div>

      <div className="overflow-x-auto rounded-lg border">
        <table className="table-sm table">
          <thead>
            <tr>
              <th>
                <input
                  type="checkbox"
                  className="checkbox checkbox-sm"
                  aria-label="Select all profiles"
                  checked={allSelected}
                  onChange={(e) => toggleAll(e.target.checked)}
                />
              </th>
              <th>Name</th>
              <th>Email</th>
              <th>Issue</th>
              <th>Status</th>
              <th>Role</th>
              <th>Apps</th>
            </tr>
          </thead>
          <tbody>
            {profiles.map((profile) => (
              <tr key={profile.id} className={selected.has(profile.id) ? "bg-primary/5" : ""}>
                <td>
                  <input
                    type="checkbox"
                    className="checkbox checkbox-sm"
                    aria-label={`Select ${profile.firstName} ${profile.lastName}`}
                    checked={selected.has(profile.id)}
                    onChange={() => toggleOne(profile.id)}
                  />
                </td>
                <td className="font-medium">
                  {profile.firstName} {profile.lastName}
                </td>
                <td className="text-base-content/70">{profile.email ?? "No email on file"}</td>
                <td>
                  <span className="badge badge-warning badge-sm text-xs">{getCategoryLabel(profile.category)}</span>
                </td>
                <td>
                  <span className="badge badge-ghost badge-sm capitalize">{profile.status ?? "—"}</span>
                </td>
                <td>
                  <span className="badge badge-ghost badge-sm capitalize">{profile.role ?? "—"}</span>
                </td>
                <td className="text-base-content/70">{profile.applicationCount}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Confirmation dialog */}
      <dialog
        ref={confirmRef}
        className="modal"
        aria-modal="true"
        aria-labelledby={promoteTitleId}
        onCancel={(event) => {
          if (promoting) {
            event.preventDefault();
            return;
          }
          confirmRef.current?.close();
        }}
      >
        <div className="modal-box">
          <h3 id={promoteTitleId} className="mb-2 font-bold text-lg">
            Promote {selected.size} profiles?
          </h3>
          <p className="text-base-content/70 text-sm">
            This will set their status to <strong>active</strong>, upgrade their role to <strong>member</strong> (if
            applicable), create member camp year records, and approve any draft applications.
          </p>

          {promoteError && (
            <div role="alert" className="alert alert-error mt-3 text-sm">
              {promoteError}
            </div>
          )}

          <div className="modal-action">
            <Button variant="ghost" size="sm" loading={promoting} onClick={() => confirmRef.current?.close()}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" loading={promoting} onClick={handlePromote}>
              {promoting ? <span className="loading loading-spinner loading-xs" /> : null}
              Confirm promote
            </Button>
          </div>
        </div>
        <form method="dialog" className="modal-backdrop">
          <button type="submit" disabled={promoting}>
            close
          </button>
        </form>
      </dialog>
    </>
  );
}
