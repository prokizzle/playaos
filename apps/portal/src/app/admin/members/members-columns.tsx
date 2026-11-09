import Link from "next/link";

import { DataTableColumnHeader } from "@playa-os/portal-ui/data-table/data-table-column-header";
import type { LegacyColumnDef } from "@tanstack/react-table/legacy";

import { MemberActions } from "./member-actions";
import { memberDetailHref } from "./member-detail-href";
import { RoleBadge, StatusBadge } from "./member-status";
import type { MemberRow } from "./use-members-query";

export const SORT_COLUMN_MAP: Record<string, string> = {
  name: "name",
  email: "email",
  role: "role",
  status: "status",
  createdAt: "created_at",
};

function AttendanceCell({ response }: { response: MemberRow["attendanceResponse"] }) {
  if (response == null) return <span className="text-base-content/40">—</span>;
  if (response === "attending") return <span className="badge badge-sm badge-success">✓ Attending</span>;
  if (response === "not_attending") return <span className="badge badge-sm badge-error">✗ Not attending</span>;
  return <span className="badge badge-sm badge-warning">? Undecided</span>;
}

export function ShelterCell({ shelterStatus }: { shelterStatus: MemberRow["shelterStatus"] }) {
  if (shelterStatus == null) return <span className="text-base-content/40">—</span>;
  if (shelterStatus === "set_up") return <span className="badge badge-sm badge-success">✓ Set up</span>;
  if (shelterStatus === "pending") {
    return <span className="badge badge-sm badge-warning">Pending join request</span>;
  }
  return <span className="text-base-content/40">Not set up</span>;
}

export function createColumns(
  roles: string[],
  statuses: string[],
  scopeToken: string | null,
): LegacyColumnDef<MemberRow>[] {
  return [
    {
      accessorKey: "name",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Name" />,
      cell: ({ row }) => (
        <Link href={memberDetailHref(row.original.id, scopeToken)} className="link link-hover font-medium">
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
      cell: ({ row }) => <RoleBadge role={row.original.role ?? "applicant"} />,
    },
    {
      accessorKey: "status",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Status" />,
      cell: ({ row }) => <StatusBadge status={row.original.status ?? "pending"} />,
    },
    {
      accessorKey: "attendanceResponse",
      header: "Attending?",
      enableSorting: false,
      meta: { className: "hidden sm:table-cell" },
      cell: ({ row }) => <AttendanceCell response={row.original.attendanceResponse} />,
    },
    {
      accessorKey: "shelterStatus",
      header: "Shelter",
      enableSorting: false,
      cell: ({ row }) => <ShelterCell shelterStatus={row.original.shelterStatus} />,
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
