"use client";

import { DataTable } from "@playa-os/portal-ui/data-table/data-table";
import { DataTableColumnHeader } from "@playa-os/portal-ui/data-table/data-table-column-header";
import { DataTablePagination } from "@playa-os/portal-ui/data-table/data-table-pagination";
import { useDataTableInstance } from "@playa-os/portal-ui/hooks/use-data-table-instance";
import type { LegacyColumnDef } from "@tanstack/react-table/legacy";
export interface StrikeCrewRosterRow {
  id: string;
  name: string | null;
  email: string | null;
  role: string | null;
  departureDate: string | null;
}

function formatDeparture(value: string | null): string {
  if (!value) return "—";
  // `date` columns arrive as YYYY-MM-DD; render at noon to avoid a TZ rollover to the prior day.
  return new Date(`${value}T12:00:00`).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

const columns: LegacyColumnDef<StrikeCrewRosterRow>[] = [
  {
    accessorKey: "name",
    header: ({ column }) => <DataTableColumnHeader column={column} title="Name" />,
    cell: ({ row }) => <span className="font-medium">{row.original.name || "—"}</span>,
  },
  {
    accessorKey: "email",
    header: ({ column }) => <DataTableColumnHeader column={column} title="Email" />,
  },
  {
    accessorKey: "role",
    header: ({ column }) => <DataTableColumnHeader column={column} title="Role" />,
    cell: ({ row }) => <span className="badge badge-ghost badge-sm capitalize">{row.original.role ?? "—"}</span>,
  },
  {
    accessorKey: "departureDate",
    header: ({ column }) => <DataTableColumnHeader column={column} title="Departure" />,
    cell: ({ row }) => formatDeparture(row.original.departureDate),
  },
];

export function StrikeCrewRosterTable({ rows }: { rows: StrikeCrewRosterRow[] }) {
  // Bounded list (the strike crew is tens of people), so the table sorts, filters,
  // and paginates client-side — no API route or filter store needed.
  const table = useDataTableInstance({
    data: rows,
    columns,
    enableRowSelection: false,
    defaultPageSize: 25,
  });

  return (
    <div className="space-y-4">
      <input
        type="search"
        placeholder="Filter by name…"
        aria-label="Filter strike-crew roster by name"
        className="input input-bordered input-sm w-full max-w-xs"
        value={(table.getColumn("name")?.getFilterValue() as string) ?? ""}
        onChange={(e) => {
          table.getColumn("name")?.setFilterValue(e.target.value);
          // The shared table hook disables autoResetPageIndex; reset to the first page
          // on filter change so a narrowed result set never lands on an empty page.
          // Guard avoids a redundant pagination update when already on page 1.
          if (table.getState().pagination.pageIndex !== 0) table.setPageIndex(0);
        }}
      />
      <div className="card bg-base-100 shadow">
        <DataTable table={table} columns={columns} />
      </div>
      <DataTablePagination table={table} />
    </div>
  );
}
