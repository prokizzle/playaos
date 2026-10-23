"use no memo";
"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import Link from "next/link";

import type { LegacyColumnDef } from "@tanstack/react-table/legacy";
import type { SortingState } from "@tanstack/table-core";

import { DataTable } from "@/components/data-table/data-table";
import { DataTableColumnHeader } from "@/components/data-table/data-table-column-header";
import { DataTablePagination } from "@/components/data-table/data-table-pagination";
import { EmptyState } from "@/components/empty-state";
import { CardListSkeleton, TableSkeleton } from "@/components/skeletons";
import { useDataTableInstance } from "@/hooks/use-data-table-instance";

import { MemberActions, type MemberActionsCallbacks } from "./member-actions";
import { getStatusLabel, roleColors, statusColors, toActionProps } from "./member-badges";
import { MemberCard } from "./member-card";
import { type MemberRow, useMembersQuery } from "./use-members-query";

/** Map camelCase column accessor IDs to snake_case DB column names for the API */
const SORT_COLUMN_MAP: Record<string, string> = {
  name: "name",
  email: "email",
  role: "role",
  status: "status",
  createdAt: "created_at",
};

function createColumns(
  roles: string[],
  statuses: string[],
  currentUserIsSuperAdmin: boolean,
  actions: MemberActionsCallbacks,
): LegacyColumnDef<MemberRow>[] {
  return [
    {
      accessorKey: "name",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Name" />,
      cell: ({ row }) => (
        <Link href={`/admin/members/${row.original.id}`} className="link link-hover font-medium">
          {row.original.name}
        </Link>
      ),
    },
    {
      accessorKey: "email",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Email" />,
      meta: { className: "hidden lg:table-cell" },
    },
    {
      accessorKey: "role",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Role" />,
      cell: ({ row }) => {
        const role = row.original.role ?? "applicant";
        return <span className={`badge ${roleColors[role] || "badge-ghost"}`}>{role}</span>;
      },
    },
    {
      accessorKey: "status",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Status" />,
      cell: ({ row }) => {
        const status = row.original.status ?? "pending";
        return <span className={`badge ${statusColors[status] || "badge-ghost"}`}>{getStatusLabel(status)}</span>;
      },
    },
    {
      accessorKey: "attendanceResponse",
      header: "Attending?",
      enableSorting: false,
      meta: { className: "hidden md:table-cell" },
      cell: ({ row }) => {
        const response = row.original.attendanceResponse;
        if (response === "attending") return <span className="badge badge-success">Attending</span>;
        if (response === "not_attending") return <span className="badge badge-error">Not attending</span>;
        if (response === "undecided") return <span className="badge badge-warning">Undecided</span>;
        return <span className="text-base-content/40">—</span>;
      },
    },
    {
      id: "shelterStatus",
      header: "Shelter",
      enableSorting: false,
      meta: { className: "hidden md:table-cell" },
      cell: ({ row }) => {
        const { attendanceResponse, shelterWizardDone, shelterAssignmentStatus } = row.original;
        // Show dash if member hasn't answered, is not attending, or is undecided
        if (attendanceResponse === null || attendanceResponse === "not_attending" || attendanceResponse === "undecided")
          return <span className="text-base-content/40">—</span>;
        if (shelterWizardDone || shelterAssignmentStatus === "confirmed") {
          return <span className="badge badge-success">Set up</span>;
        }
        if (shelterAssignmentStatus === "pending") {
          return <span className="badge badge-warning">Pending</span>;
        }
        return <span className="badge badge-neutral">Not set up</span>;
      },
    },
    {
      id: "actions",
      header: "Actions",
      enableSorting: false,
      enableHiding: false,
      cell: ({ row }) => (
        <MemberActions
          member={toActionProps(row.original)}
          roles={roles}
          statuses={statuses}
          currentUserIsSuperAdmin={currentUserIsSuperAdmin}
          actions={actions}
        />
      ),
    },
  ];
}

interface MembersTableProps {
  roles: string[];
  statuses: string[];
  currentUserIsSuperAdmin: boolean;
  actions: MemberActionsCallbacks;
}

export function MembersTable({ roles, statuses, currentUserIsSuperAdmin, actions }: MembersTableProps) {
  const columns = useMemo(
    () => createColumns(roles, statuses, currentUserIsSuperAdmin, actions),
    [roles, statuses, currentUserIsSuperAdmin, actions],
  );

  // Filter state — default to "attending" so admins see current-year attendees first
  const [role, setRole] = useState("all");
  const [status, setStatus] = useState("all");
  const [attending, setAttending] = useState<"true" | "all">("true");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");

  // Table state
  const [pagination, setPagination] = useState({ pageIndex: 0, pageSize: 20 });
  const [sorting, setSorting] = useState<SortingState>([]);

  // Debounce search input
  const debounceRef = useRef<ReturnType<typeof setTimeout>>(null);
  useEffect(() => {
    debounceRef.current = setTimeout(() => setDebouncedSearch(search), 300);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [search]);

  // Reset page on filter/search change — deps are intentional triggers, not values used in the callback
  // biome-ignore lint/correctness/useExhaustiveDependencies: effect must fire when filters change
  useEffect(() => {
    setPagination((prev) => ({ ...prev, pageIndex: 0 }));
  }, [role, status, attending, debouncedSearch]);

  // Derive sort params from TanStack sorting state
  const sortBy = sorting.length > 0 ? (SORT_COLUMN_MAP[sorting[0].id] ?? "created_at") : "created_at";
  const sortOrder = sorting.length > 0 ? (sorting[0].desc ? "desc" : "asc") : "desc";

  const { data, isLoading, isPlaceholderData } = useMembersQuery({
    page: pagination.pageIndex,
    pageSize: pagination.pageSize,
    role,
    status,
    attending,
    search: debouncedSearch,
    sortBy,
    sortOrder,
  });

  const table = useDataTableInstance({
    data: data?.members ?? [],
    columns,
    enableRowSelection: false,
    manualPagination: true,
    manualSorting: true,
    rowCount: data?.total ?? 0,
    pagination,
    onPaginationChange: setPagination,
    onSortingChange: setSorting,
    sorting,
  });

  return (
    <div className="space-y-4">
      {/* Inline Filters */}
      <div className="card bg-base-100 p-4 shadow sm:p-6">
        <div className="grid grid-cols-1 gap-3 sm:flex sm:flex-wrap sm:gap-4">
          <fieldset className="fieldset">
            <label className="fieldset-legend sr-only" htmlFor="search">
              Search
            </label>
            <input
              id="search"
              type="text"
              placeholder="Search name or email..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="input input-bordered w-full bg-base-200 sm:w-48"
            />
          </fieldset>
          <div className="grid grid-cols-2 gap-3 sm:contents">
            <fieldset className="fieldset">
              <label className="fieldset-legend sr-only" htmlFor="filter-attending">
                Attending
              </label>
              <select
                id="filter-attending"
                value={attending}
                onChange={(e) => setAttending(e.target.value as "true" | "all")}
                className="select select-bordered w-full bg-base-200 sm:w-44"
              >
                <option value="true">Attending {new Date().getFullYear()}</option>
                <option value="all">All Members</option>
              </select>
            </fieldset>
            <fieldset className="fieldset">
              <label className="fieldset-legend sr-only" htmlFor="filter-role">
                Role
              </label>
              <select
                id="filter-role"
                value={role}
                onChange={(e) => setRole(e.target.value)}
                className="select select-bordered w-full bg-base-200 sm:w-36"
              >
                <option value="all">All Roles</option>
                {roles.map((r) => (
                  <option key={r} value={r}>
                    {r.charAt(0).toUpperCase() + r.slice(1)}
                  </option>
                ))}
              </select>
            </fieldset>
            <fieldset className="fieldset">
              <label className="fieldset-legend sr-only" htmlFor="filter-status">
                Status
              </label>
              <select
                id="filter-status"
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className="select select-bordered w-full bg-base-200 sm:w-36"
              >
                <option value="all">All Statuses</option>
                {statuses.map((s) => (
                  <option key={s} value={s}>
                    {s.charAt(0).toUpperCase() + s.slice(1)}
                  </option>
                ))}
              </select>
            </fieldset>
          </div>
          {(role !== "all" || status !== "all" || attending !== "true" || search) && (
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => {
                setRole("all");
                setStatus("all");
                setAttending("true");
                setSearch("");
              }}
            >
              Clear
            </button>
          )}
        </div>
      </div>

      {/* Mobile card list */}
      <div className={`transition-opacity sm:hidden ${isPlaceholderData ? "opacity-60" : ""}`}>
        {isLoading ? (
          <CardListSkeleton />
        ) : (data?.members ?? []).length === 0 ? (
          <div className="card bg-base-100 shadow">
            <div className="card-body p-8 text-center">
              {role !== "all" || status !== "all" || attending !== "true" || search
                ? "No members match your filters."
                : "No members yet."}
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            {(data?.members ?? []).map((member) => (
              <MemberCard
                key={member.id}
                member={member}
                roles={roles}
                statuses={statuses}
                currentUserIsSuperAdmin={currentUserIsSuperAdmin}
                actions={actions}
              />
            ))}
          </div>
        )}
      </div>

      {/* Desktop table — overflow-visible lets per-row dropdown menus escape the card */}
      <div
        className={`card hidden overflow-visible bg-base-100 shadow transition-opacity sm:block ${isPlaceholderData ? "opacity-60" : ""}`}
      >
        {isLoading ? (
          <TableSkeleton rows={8} cols={5} />
        ) : (
          <DataTable
            table={table}
            columns={columns}
            overflowVisible
            emptyCell={
              <EmptyState
                title={
                  role !== "all" || status !== "all" || attending !== "true" || search
                    ? "No members match your filters."
                    : "No members yet."
                }
              />
            }
          />
        )}
      </div>
      {!isLoading && <DataTablePagination table={table} />}
    </div>
  );
}
