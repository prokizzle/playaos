"use client";

import { useState, useTransition } from "react";

import { useRouter } from "next/navigation";

import { EmptyState } from "@/components/empty-state";
import type { Result } from "@/lib/errors/result";

import type { NeedsAttentionProfile } from "./actions";
import { PromoteDialog } from "./promote-dialog";

export interface NeedsAttentionTabActions {
  deleteProfiles: (profileIds: string[]) => Promise<Result<void>>;
  promoteToActive: (profileIds: string[]) => Promise<Result<void>>;
}

interface NeedsAttentionTabProps {
  profiles: NeedsAttentionProfile[];
  actions: NeedsAttentionTabActions;
}

export function NeedsAttentionTab({ profiles, actions }: NeedsAttentionTabProps) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [promoteTargets, setPromoteTargets] = useState<NeedsAttentionProfile[] | null>(null);
  const [isPending, startTransition] = useTransition();

  function toggleSelect(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    if (selected.size === profiles.length) {
      setSelected(new Set());
    } else {
      setSelected(new Set(profiles.map((p) => p.id)));
    }
  }

  function handleBulkPromote() {
    const targets = profiles.filter((p) => selected.has(p.id));
    setPromoteTargets(targets);
  }

  function handleBulkDelete() {
    if (!confirm(`Delete ${selected.size} profile(s)? This cannot be undone.`)) return;
    startTransition(async () => {
      const result = await actions.deleteProfiles([...selected]);
      if (!result.success) {
        alert(`Error: ${result.error}`);
        return;
      }
      setSelected(new Set());
      router.refresh();
    });
  }

  if (profiles.length === 0) {
    return <EmptyState emoji="✅" title="Everything looks good — no profiles need attention" />;
  }

  return (
    <div className="space-y-4">
      {selected.size > 0 && (
        <div className="flex items-center gap-3 rounded-lg bg-base-200 p-3">
          <span className="font-medium text-sm">{selected.size} selected</span>
          <button type="button" className="btn btn-primary btn-sm" onClick={handleBulkPromote}>
            Bulk Promote
          </button>
          <button
            type="button"
            className="btn btn-error btn-outline btn-sm"
            disabled={isPending}
            onClick={handleBulkDelete}
          >
            Delete
          </button>
        </div>
      )}

      {/* Mobile: card layout */}
      <div className="space-y-3 md:hidden">
        <label className="flex cursor-pointer items-center gap-2 px-1">
          <input
            type="checkbox"
            className="checkbox checkbox-sm"
            checked={selected.size === profiles.length}
            onChange={toggleAll}
          />
          <span className="text-base-content/60 text-sm">Select all</span>
        </label>
        {profiles.map((p) => (
          <div
            key={p.id}
            className={`rounded-lg border p-3 ${selected.has(p.id) ? "border-primary bg-primary/5" : "border-base-300 bg-base-100"}`}
          >
            <div className="flex items-start gap-3">
              <input
                type="checkbox"
                className="checkbox checkbox-sm mt-0.5"
                checked={selected.has(p.id)}
                onChange={() => toggleSelect(p.id)}
                aria-label={`Select ${p.firstName} ${p.lastName}`}
              />
              <div className="min-w-0 flex-1">
                <div className="font-medium">
                  {p.firstName} {p.lastName}
                </div>
                <div className="truncate text-base-content/60 text-sm">{p.email}</div>
                <div className="mt-1 flex flex-wrap gap-1">
                  <span className="badge badge-sm">{p.role}</span>
                  <span className="badge badge-warning badge-sm">{p.status}</span>
                  <span className="badge badge-ghost badge-sm">{p.provider ?? "email"}</span>
                </div>
                <div className="mt-1 text-base-content/50 text-xs">{p.reasonLabel}</div>
              </div>
              <button
                type="button"
                className="btn btn-primary btn-xs"
                onClick={() => setPromoteTargets([p])}
                aria-label={`Promote ${p.firstName} ${p.lastName}`}
              >
                Promote
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* Desktop: table layout */}
      <div className="hidden overflow-x-auto md:block">
        <table className="table-sm table">
          <thead>
            <tr>
              <th>
                <input
                  type="checkbox"
                  className="checkbox checkbox-sm"
                  checked={selected.size === profiles.length}
                  onChange={toggleAll}
                />
              </th>
              <th>Name</th>
              <th>Email</th>
              <th>Role</th>
              <th>Status</th>
              <th>Provider</th>
              <th>Reason</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {profiles.map((p) => (
              <tr key={p.id} className="hover">
                <td>
                  <input
                    type="checkbox"
                    className="checkbox checkbox-sm"
                    checked={selected.has(p.id)}
                    onChange={() => toggleSelect(p.id)}
                  />
                </td>
                <td className="font-medium">
                  {p.firstName} {p.lastName}
                </td>
                <td className="text-sm">{p.email}</td>
                <td>
                  <span className="badge badge-sm">{p.role}</span>
                </td>
                <td>
                  <span className="badge badge-warning badge-sm">{p.status}</span>
                </td>
                <td className="text-xs">{p.provider ?? "email"}</td>
                <td className="max-w-xs text-base-content/60 text-xs">{p.reasonLabel}</td>
                <td>
                  <button type="button" className="btn btn-primary btn-xs" onClick={() => setPromoteTargets([p])}>
                    Promote
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {promoteTargets && (
        <PromoteDialog
          profiles={promoteTargets}
          onClose={() => {
            setPromoteTargets(null);
            setSelected(new Set());
          }}
          actions={{ promoteToActive: actions.promoteToActive }}
        />
      )}
    </div>
  );
}
