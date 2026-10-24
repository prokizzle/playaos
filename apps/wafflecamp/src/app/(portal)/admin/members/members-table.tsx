"use no memo";
"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import Link from "next/link";

import { AdminMemberRoster } from "@playaos/ui-kit/admin";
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

  const { data, isLoading, isPlaceholderData, error, refetch } = useMembersQuery({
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

  const filtered = role !== "all" || status !== "all" || attending !== "true" || Boolean(search);
  return (
    <AdminMemberRoster
      search={{ value: search, onChange: setSearch }}
      filters={[
        {
          id: "attending",
          label: "Attending",
          value: attending,
          options: [
            { value: "true", label: "Attending current camp year" },
            { value: "all", label: "All Members" },
          ],
          onChange: (value) => setAttending(value === "true" ? "true" : "all"),
        },
        {
          id: "role",
          label: "Role",
          value: role,
          options: [
            { value: "all", label: "All Roles" },
            ...roles.map((value) => ({ value, label: value.charAt(0).toUpperCase() + value.slice(1) })),
          ],
          onChange: setRole,
        },
        {
          id: "status",
          label: "Status",
          value: status,
          options: [
            { value: "all", label: "All Statuses" },
            ...statuses.map((value) => ({ value, label: value.charAt(0).toUpperCase() + value.slice(1) })),
          ],
          onChange: setStatus,
        },
      ]}
      onClear={() => {
        setRole("all");
        setStatus("all");
        setAttending("true");
        setSearch("");
      }}
      rows={data?.members ?? []}
      loading={isLoading}
      refreshing={isPlaceholderData}
      error={error ? "Member information is unavailable. Please try again." : null}
      onRetry={() => {
        void refetch();
      }}
      filtered={filtered}
      renderMobileRow={(member) => (
        <MemberCard
          member={member}
          roles={roles}
          statuses={statuses}
          currentUserIsSuperAdmin={currentUserIsSuperAdmin}
          actions={actions}
        />
      )}
      loadingMobile={<CardListSkeleton />}
      loadingDesktop={<TableSkeleton rows={8} cols={5} />}
      desktopTable={
        <DataTable
          table={table}
          columns={columns}
          overflowVisible
          emptyCell={<EmptyState title={filtered ? "No members match your filters." : "No members yet."} />}
        />
      }
      pagination={<DataTablePagination table={table} />}
    />
  );
}
