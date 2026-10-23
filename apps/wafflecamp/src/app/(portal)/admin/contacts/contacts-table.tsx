"use no memo";
"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import type { LegacyColumnDef } from "@tanstack/react-table/legacy";
import type { SortingState } from "@tanstack/table-core";
import { Loader2, RefreshCw, Trash2 } from "lucide-react";

import { DataTable } from "@/components/data-table/data-table";
import { DataTableColumnHeader } from "@/components/data-table/data-table-column-header";
import { DataTablePagination } from "@/components/data-table/data-table-pagination";
import { TableSkeleton } from "@/components/skeletons";
import { useDataTableInstance } from "@/hooks/use-data-table-instance";
import { logError } from "@/lib/errors/logger";

import { ContactDetailPanel } from "./contact-detail-panel";
import {
  type ContactSyncRow,
  type ProfileStatusFilter,
  type SyncStatusFilter,
  useContactSyncQuery,
} from "./use-contacts-query";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface ContactsTableActions {
  syncSingle: (
    profileId: string,
  ) => Promise<
    { success: true; data: { status: "created" | "updated"; resourceName: string } } | { success: false; error: string }
  >;
  syncAll: () => Promise<
    | {
        success: true;
        data: {
          total: number;
          synced: number;
          created: number;
          updated: number;
          failed: number;
          errors: Array<{ profileId: string; name: string; error: string }>;
        };
      }
    | { success: false; error: string }
  >;
  // biome-ignore lint/suspicious/noConfusingVoidType: matches Result<void> from withErrorHandling
  deleteContact: (profileId: string) => Promise<{ success: true; data: void } | { success: false; error: string }>;
  getDetail: (
    resourceName: string,
  ) => Promise<
    | { success: true; data: { name: string; email: string; phone: string | null; birthday: string | null } }
    | { success: false; error: string }
  >;
}

interface ContactsTableProps {
  actions: ContactsTableActions;
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const syncStatusBadge: Record<string, { className: string; label: string }> = {
  synced: { className: "badge-success", label: "Synced" },
  failed: { className: "badge-error", label: "Failed" },
  deleted: { className: "badge-warning", label: "Deleted" },
};

const SORT_COLUMN_MAP: Record<string, string> = {
  name: "first_name",
  email: "email",
  phone: "phone",
  birthday: "birthday",
  syncStatus: "sync_status",
  syncedAt: "synced_at",
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatRelativeTime(dateStr: string): string {
  const date = new Date(dateStr);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60_000);

  if (diffMins < 1) return "Just now";
  if (diffMins < 60) return `${diffMins}m ago`;
  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString();
}

// ---------------------------------------------------------------------------
// Columns
// ---------------------------------------------------------------------------

function createColumns(
  loadingRows: Set<string>,
  isSyncing: boolean,
  onSync: (profileId: string) => void,
  onDelete: (profileId: string) => void,
): LegacyColumnDef<ContactSyncRow>[] {
  return [
    {
      accessorKey: "name",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Name" />,
      cell: ({ row }) => (
        <span className="font-medium">
          {row.original.firstName} {row.original.lastName}
        </span>
      ),
    },
    {
      accessorKey: "email",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Email" />,
    },
    {
      accessorKey: "phone",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Phone" />,
      cell: ({ row }) => row.original.phone ?? "--",
    },
    {
      accessorKey: "birthday",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Birthday" />,
      cell: ({ row }) => {
        const bday = row.original.birthday;
        if (!bday) return "--";
        return new Date(bday).toLocaleDateString();
      },
    },
    {
      accessorKey: "syncStatus",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Sync Status" />,
      cell: ({ row }) => {
        const status = row.original.syncStatus;
        const badge = status ? syncStatusBadge[status] : null;
        if (badge) {
          return <span className={`badge ${badge.className}`}>{badge.label}</span>;
        }
        return <span className="badge badge-ghost">Not Synced</span>;
      },
    },
    {
      accessorKey: "syncedAt",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Last Synced" />,
      cell: ({ row }) => {
        const syncedAt = row.original.syncedAt;
        if (!syncedAt) return "--";
        return formatRelativeTime(syncedAt);
      },
    },
    {
      id: "actions",
      header: "Actions",
      enableSorting: false,
      enableHiding: false,
      cell: ({ row }) => {
        const profileId = row.original.profileId;
        const isRowLoading = loadingRows.has(profileId);
        const disabled = isRowLoading || isSyncing;

        return (
          <div className="flex items-center gap-1">
            <button
              type="button"
              className="btn btn-ghost btn-sm btn-square"
              disabled={disabled}
              onClick={() => onSync(profileId)}
              title="Sync to Google Contacts"
            >
              {isRowLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm btn-square text-error"
              disabled={disabled || !row.original.googleResourceName}
              onClick={() => onDelete(profileId)}
              title="Remove from Google Contacts"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        );
      },
    },
  ];
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function ContactsTable({ actions }: ContactsTableProps) {
  const queryClient = useQueryClient();

  // Filter state
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [syncStatus, setSyncStatus] = useState<SyncStatusFilter>("all");
  const [profileStatus, setProfileStatus] = useState<ProfileStatusFilter>("all");

  // Table state
  const [pagination, setPagination] = useState({ pageIndex: 0, pageSize: 20 });
  const [sorting, setSorting] = useState<SortingState>([]);

  // Action state
  const [loadingRows, setLoadingRows] = useState<Set<string>>(new Set());
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncAlert, setSyncAlert] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  // Debounce search input
  const debounceRef = useRef<ReturnType<typeof setTimeout>>(null);
  useEffect(() => {
    debounceRef.current = setTimeout(() => setDebouncedSearch(search), 300);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [search]);

  // Reset page on filter/search change
  // biome-ignore lint/correctness/useExhaustiveDependencies: effect must fire when filters change
  useEffect(() => {
    setPagination((prev) => ({ ...prev, pageIndex: 0 }));
  }, [syncStatus, profileStatus, debouncedSearch]);

  // Derive sort params from TanStack sorting state
  const sortBy = sorting.length > 0 ? (SORT_COLUMN_MAP[sorting[0].id] ?? "first_name") : "first_name";
  const sortOrder = sorting.length > 0 ? (sorting[0].desc ? "desc" : "asc") : "asc";

  const { data, isLoading, isPlaceholderData } = useContactSyncQuery({
    page: pagination.pageIndex,
    pageSize: pagination.pageSize,
    sortBy,
    sortOrder,
    search: debouncedSearch,
    syncStatus,
    profileStatus,
  });

  // Row action handlers
  function handleSync(profileId: string) {
    setLoadingRows((prev) => new Set(prev).add(profileId));
    actions
      .syncSingle(profileId)
      .then((result) => {
        if (result.success) {
          setSyncAlert({ type: "success", message: `Contact synced (${result.data.status}).` });
        } else {
          setSyncAlert({ type: "error", message: result.error });
        }
        queryClient.invalidateQueries({ queryKey: ["admin", "contacts"] });
      })
      .catch((err) => {
        logError(err, { action: "ContactsTable.syncSingle" });
        setSyncAlert({ type: "error", message: "Failed to sync contact. Please try again." });
      })
      .finally(() => {
        setLoadingRows((prev) => {
          const next = new Set(prev);
          next.delete(profileId);
          return next;
        });
      });
  }

  function handleDelete(profileId: string) {
    if (!window.confirm("Remove this contact from Google? This won't delete the member from the database.")) return;

    setLoadingRows((prev) => new Set(prev).add(profileId));
    actions
      .deleteContact(profileId)
      .then((result) => {
        if (result.success) {
          setSyncAlert({ type: "success", message: "Contact removed from Google." });
        } else {
          setSyncAlert({ type: "error", message: result.error });
        }
        queryClient.invalidateQueries({ queryKey: ["admin", "contacts"] });
      })
      .catch((err) => {
        logError(err, { action: "ContactsTable.deleteContact" });
        setSyncAlert({ type: "error", message: "Failed to remove contact. Please try again." });
      })
      .finally(() => {
        setLoadingRows((prev) => {
          const next = new Set(prev);
          next.delete(profileId);
          return next;
        });
      });
  }

  function handleSyncAll() {
    setIsSyncing(true);
    setSyncAlert(null);
    actions
      .syncAll()
      .then((result) => {
        if (result.success) {
          const { total, synced, created, updated, failed } = result.data;
          setSyncAlert({
            type: failed > 0 ? "error" : "success",
            message: `Sync complete: ${synced}/${total} synced (${created} created, ${updated} updated, ${failed} failed).`,
          });
        } else {
          setSyncAlert({ type: "error", message: result.error });
        }
        queryClient.invalidateQueries({ queryKey: ["admin", "contacts"] });
      })
      .catch((err) => {
        logError(err, { action: "ContactsTable.syncAll" });
        setSyncAlert({ type: "error", message: "Sync failed unexpectedly. Please try again." });
      })
      .finally(() => {
        setIsSyncing(false);
      });
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: handlers recreate on every render; loadingRows+isSyncing are the meaningful deps
  const columns = useMemo(
    () => createColumns(loadingRows, isSyncing, handleSync, handleDelete),
    [loadingRows, isSyncing],
  );

  const table = useDataTableInstance({
    data: data?.data ?? [],
    columns,
    enableRowSelection: false,
    manualPagination: true,
    manualSorting: true,
    rowCount: data?.total ?? 0,
    pagination,
    onPaginationChange: setPagination,
    onSortingChange: setSorting,
    sorting,
    getRowId: (row) => row.profileId,
  });

  const hasActiveFilters = syncStatus !== "all" || profileStatus !== "all" || search !== "";

  return (
    <div className="space-y-4">
      {/* Alert */}
      {syncAlert && (
        <div className={`alert ${syncAlert.type === "success" ? "alert-success" : "alert-error"}`}>
          <span>{syncAlert.message}</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSyncAlert(null)}>
            Dismiss
          </button>
        </div>
      )}

      {/* Filters */}
      <div className="card bg-base-100 shadow">
        <div className="card-body border-base-300 border-b">
          <h2 className="font-semibold text-base-content text-lg">Filters</h2>
        </div>
        <div className="card-body">
          <div className="flex flex-wrap items-end gap-4">
            <fieldset className="fieldset">
              <label className="fieldset-legend sr-only" htmlFor="contacts-search">
                Search
              </label>
              <input
                id="contacts-search"
                type="text"
                placeholder="Search name, email, phone..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="input input-bordered w-full bg-base-200 sm:w-56"
              />
            </fieldset>
            <fieldset className="fieldset">
              <label className="fieldset-legend sr-only" htmlFor="filter-sync-status">
                Sync Status
              </label>
              <select
                id="filter-sync-status"
                value={syncStatus}
                onChange={(e) => setSyncStatus(e.target.value as SyncStatusFilter)}
                className="select select-bordered w-full bg-base-200 sm:w-40"
              >
                <option value="all">All Statuses</option>
                <option value="synced">Synced</option>
                <option value="not_synced">Not Synced</option>
                <option value="failed">Failed</option>
                <option value="deleted">Deleted</option>
              </select>
            </fieldset>
            <fieldset className="fieldset">
              <label className="fieldset-legend sr-only" htmlFor="filter-profile-status">
                Profile Status
              </label>
              <select
                id="filter-profile-status"
                value={profileStatus}
                onChange={(e) => setProfileStatus(e.target.value as ProfileStatusFilter)}
                className="select select-bordered w-full bg-base-200 sm:w-36"
              >
                <option value="all">All</option>
                <option value="active">Active</option>
              </select>
            </fieldset>
            {hasActiveFilters && (
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => {
                  setSearch("");
                  setSyncStatus("all");
                  setProfileStatus("all");
                }}
              >
                Clear
              </button>
            )}
            <div className="ml-auto">
              <button type="button" className="btn btn-primary" disabled={isSyncing} onClick={handleSyncAll}>
                {isSyncing ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Syncing All...
                  </>
                ) : (
                  <>
                    <RefreshCw className="h-4 w-4" />
                    Sync All
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Table */}
      <div
        className={`card overflow-hidden bg-base-100 shadow transition-opacity ${isPlaceholderData ? "opacity-60" : ""}`}
      >
        {isLoading ? (
          <TableSkeleton rows={10} cols={7} />
        ) : (
          <DataTable
            table={table}
            columns={columns}
            renderSubComponent={({ row }) => (
              <ContactDetailPanel
                firstName={row.original.firstName}
                lastName={row.original.lastName}
                email={row.original.email}
                phone={row.original.phone}
                birthday={row.original.birthday}
                googleResourceName={row.original.googleResourceName}
                syncStatus={row.original.syncStatus}
                getDetail={actions.getDetail}
              />
            )}
          />
        )}
      </div>
      {!isLoading && <DataTablePagination table={table} />}
    </div>
  );
}
