"use client";

import { useState, useTransition } from "react";

import { useRouter } from "next/navigation";

import { EmptyState } from "@/components/empty-state";
import type { Result } from "@/lib/errors/result";

import type { OrphanProfile } from "./actions";

export interface OrphansTabActions {
  deleteProfiles: (profileIds: string[]) => Promise<Result<void>>;
}

interface OrphansTabProps {
  profiles: OrphanProfile[];
  actions: OrphansTabActions;
}

export function OrphansTab({ profiles, actions }: OrphansTabProps) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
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

  function handleDeleteOne(profile: OrphanProfile) {
    if (!confirm(`Delete ${profile.email}?`)) return;
    startTransition(async () => {
      const result = await actions.deleteProfiles([profile.id]);
      if (!result.success) {
        alert(`Error: ${result.error}`);
        return;
      }
      router.refresh();
    });
  }

  function handleBulkDelete() {
    if (!confirm(`Delete ${selected.size} orphan profile(s)? This cannot be undone.`)) return;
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
    return <EmptyState emoji="✅" title="No orphaned profiles — everything is linked up" />;
  }

  return (
    <div className="space-y-4">
      {selected.size > 0 && (
        <div className="flex items-center gap-3 rounded-lg bg-base-200 p-3">
          <span className="font-medium text-sm">{selected.size} selected</span>
          <button
            type="button"
            className="btn btn-error btn-outline btn-sm"
            disabled={isPending}
            onClick={handleBulkDelete}
          >
            {isPending ? <span className="loading loading-spinner loading-sm" /> : "Delete Selected"}
          </button>
        </div>
      )}

      <p className="text-base-content/60 text-sm">
        These are auto-created profiles with default &quot;New User&quot; name that have never signed in. They can be
        safely deleted or re-invited.
      </p>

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
                aria-label={`Select ${p.email}`}
              />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm">{p.email}</div>
                <div className="mt-1 flex gap-2 text-base-content/50 text-xs">
                  <span>{p.provider ?? "email"}</span>
                  <span>&middot;</span>
                  <span>{new Date(p.createdAt).toLocaleDateString()}</span>
                </div>
              </div>
              <button
                type="button"
                className="btn btn-error btn-outline btn-xs"
                disabled={isPending}
                onClick={() => handleDeleteOne(p)}
                aria-label={`Delete ${p.email}`}
              >
                Delete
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
              <th>Email</th>
              <th>Provider</th>
              <th>Created</th>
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
                <td className="text-sm">{p.email}</td>
                <td className="text-xs">{p.provider ?? "email"}</td>
                <td className="text-xs">{new Date(p.createdAt).toLocaleDateString()}</td>
                <td>
                  <button
                    type="button"
                    className="btn btn-error btn-outline btn-xs"
                    disabled={isPending}
                    onClick={() => handleDeleteOne(p)}
                  >
                    Delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
