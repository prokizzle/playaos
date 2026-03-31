"use no memo";
"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import Link from "next/link";

import type { ColumnDef, SortingState } from "@tanstack/react-table";

import { DataTable } from "@/components/data-table/data-table";
import { DataTableColumnHeader } from "@/components/data-table/data-table-column-header";
import { DataTablePagination } from "@/components/data-table/data-table-pagination";
import { useDataTableInstance } from "@/hooks/use-data-table-instance";

import { MemberActions } from "./member-actions";
import { type MemberRow, useMembersQuery } from "./use-members-query";

const roleColors: Record<string, string> = {
  admin: "badge-error",
  member: "badge-primary",
  applicant: "badge-secondary",
};

function formatRoleLabel(role: string): string {
  return role.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

const statusColors: Record<string, string> = {
  active: "badge-success",
  approved: "badge-success",
  pending: "badge-warning",
  registered: "badge-ghost",
  rejected: "badge-error",
  inactive: "badge-ghost",
};

/** Map camelCase column accessor IDs to snake_case DB column names for the API */
const SORT_COLUMN_MAP: Record<string, string> = {
  name: "name",
  email: "email",
  role: "role",
  status: "status",
  createdAt: "created_at",
};

function createColumns(roles: string[], statuses: string[]): ColumnDef<MemberRow>[] {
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
    },
    {
      accessorKey: "role",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Role" />,
      cell: ({ row }) => {
        const role = row.original.role ?? "applicant";
        return <span className={`badge ${roleColors[role] || "badge-ghost"}`}>{formatRoleLabel(role)}</span>;
      },
    },
    {
      accessorKey: "status",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Status" />,
      cell: ({ row }) => {
        const status = row.original.status ?? "pending";
        return <span className={`badge ${statusColors[status] || "badge-ghost"}`}>{status}</span>;
      },
    },
    {
      accessorKey: "attendanceResponse",
      header: "Attending?",
      enableSorting: false,
      cell: ({ row }) => {
        const response = row.original.attendanceResponse;
        if (response === null || response === undefined) {
          return <span className="text-base-content/40">—</span>;
        }
        if (response === "attending") {
          return <span className="badge badge-sm badge-success">✓ Attending</span>;
        }
        if (response === "not_attending") {
          return <span className="badge badge-sm badge-error">✗ Not attending</span>;
        }
        // undecided
        return <span className="badge badge-sm badge-warning">? Undecided</span>;
      },
    },
    {
      accessorKey: "shelterStatus",
      header: "Shelter",
      enableSorting: false,
      cell: ({ row }) => {
        const shelterStatus = row.original.shelterStatus;
        if (shelterStatus === null || shelterStatus === undefined) {
          return <span className="text-base-content/40">—</span>;
        }
        if (shelterStatus === "set_up") {
          return <span className="badge badge-sm badge-success">✓ Set up</span>;
        }
        if (shelterStatus === "pending") {
          return <span className="badge badge-sm badge-warning">Pending join request</span>;
        }
        // not_set_up
        return <span className="text-base-content/40">Not set up</span>;
      },
    },
    {
      id: "actions",
      header: "Actions",
      enableSorting: false,
      enableHiding: false,
      cell: ({ row }) => (
        <MemberActions
          member={{
            id: row.original.id,
            name: row.original.name,
            email: row.original.email,
            phone: row.original.phone,
            role: row.original.role,
            status: row.original.status,
            admin_roles: row.original.adminRoles,
            invited_at: row.original.invitedAt,
          }}
          roles={roles}
          statuses={statuses}
        />
      ),
    },
  ];
}

interface MembersTableProps {
  roles: string[];
  statuses: string[];
}

export function MembersTable({ roles, statuses }: MembersTableProps) {
  const columns = useMemo(() => createColumns(roles, statuses), [roles, statuses]);

  // Filter state
  const [role, setRole] = useState("all");
  const [status, setStatus] = useState("all");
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
  }, [role, status, debouncedSearch]);

  // Derive sort params from TanStack sorting state
  const sortBy = sorting.length > 0 ? (SORT_COLUMN_MAP[sorting[0].id] ?? "created_at") : "created_at";
  const sortOrder = sorting.length > 0 ? (sorting[0].desc ? "desc" : "asc") : "desc";

  const { data, isLoading, isPlaceholderData } = useMembersQuery({
    page: pagination.pageIndex,
    pageSize: pagination.pageSize,
    role,
    status,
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
      <div className="rounded-lg border border-base-300 bg-base-100 shadow-sm">
        <div className="border-base-300 border-b p-6">
          <h2 className="font-semibold text-base-content text-lg">Filters</h2>
        </div>
        <div className="p-6">
          <div className="flex flex-wrap gap-4">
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
                className="input input-bordered w-full sm:w-48"
              />
            </fieldset>
            <fieldset className="fieldset">
              <label className="fieldset-legend sr-only" htmlFor="filter-role">
                Role
              </label>
              <select
                id="filter-role"
                value={role}
                onChange={(e) => setRole(e.target.value)}
                className="select select-bordered w-full sm:w-36"
              >
                <option value="all">All Roles</option>
                {roles.map((r) => (
                  <option key={r} value={r}>
                    {formatRoleLabel(r)}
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
                className="select select-bordered w-full sm:w-36"
              >
                <option value="all">All Statuses</option>
                {statuses.map((s) => (
                  <option key={s} value={s}>
                    {s.charAt(0).toUpperCase() + s.slice(1)}
                  </option>
                ))}
              </select>
            </fieldset>
            {(role !== "all" || status !== "all" || search) && (
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => {
                  setRole("all");
                  setStatus("all");
                  setSearch("");
                }}
              >
                Clear
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Table */}
      <div
        className={`rounded-lg border border-base-300 bg-base-100 shadow-sm transition-opacity ${isPlaceholderData ? "opacity-60" : ""}`}
      >
        {isLoading ? (
          <div className="flex items-center justify-center p-12">
            <span className="loading loading-spinner loading-lg" />
          </div>
        ) : (
          <DataTable table={table} columns={columns} />
        )}
      </div>
      {!isLoading && <DataTablePagination table={table} />}
    </div>
  );
}
