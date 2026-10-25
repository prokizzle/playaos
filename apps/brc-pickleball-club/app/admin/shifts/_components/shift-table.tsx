"use client";

import { useCallback, useState } from "react";
import type { LegacyColumnDef as ColumnDef } from "@tanstack/react-table/legacy";
import type { SortingState } from "@tanstack/react-table";
type VisibilityState = Record<string, boolean>;
import {
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useLegacyTable as useReactTable,
} from "@tanstack/react-table/legacy";
import { DataTable, DataTableColumnHeader, DataTablePagination, DataTableViewOptions } from "@playaos/ui-default";
import type { Shift } from "@playaos/api-client";

const columnHeaderClass = "text-court/70 text-xs";
const tableClass = "";
const viewOptionsClass = "";
const paginationClass = "";

type MemberInfo = { name?: string | null; firstName?: string | null; lastName?: string | null };

function memberName(member: MemberInfo | undefined): string {
  if (!member) return "Unknown";
  return member.name || [member.firstName, member.lastName].filter(Boolean).join(" ").trim() || "Unknown";
}

interface ShiftRow {
  id: string;
  typeName: string;
  date: string;
  dateMs: number;
  time: string;
  filled: number;
  max: number | null;
  published: boolean;
  signups: { userId: string; name: string; status: string; role: string }[];
}

function toShiftRow(shift: Shift, memberById: Record<string, MemberInfo>): ShiftRow {
  const canceled = (s: Shift["shiftSignups"][number]) =>
    Boolean(s.canceledAt) || s.status === "canceled" || s.status === "cancelled";
  const queued = (s: Shift["shiftSignups"][number]) => Boolean(s.waitlistedAt) || s.status === "waitlisted";
  const signups = shift.shiftSignups.map((s) => {
    const m = memberById[s.userId];
    return {
      userId: s.userId,
      name: memberName(m),
      status: canceled(s) ? "canceled" : queued(s) ? "waitlisted" : (s.status ?? "confirmed"),
      role: s.role ?? "—",
    };
  });

  return {
    id: shift.id,
    typeName: shift.shiftType?.name ?? "Shift",
    date: new Date(`${shift.shiftDate}T12:00:00`).toLocaleDateString("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
    }),
    dateMs: new Date(shift.shiftDate).getTime(),
    time:
      shift.startTime && shift.endTime
        ? `${shift.startTime}–${shift.endTime}`
        : shift.startTime
          ? shift.startTime
          : "—",
    filled: shift.shiftSignups.filter((signup) => !canceled(signup) && !queued(signup)).length,
    max: shift.maxSlots,
    published: shift.isPublished ?? false,
    signups,
  };
}

export function ShiftTable({ shifts, memberById }: { shifts: Shift[]; memberById: Record<string, MemberInfo> }) {
  const data = shifts.map((s) => toShiftRow(s, memberById));
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const handleToggle = useCallback((id: string) => {
    setExpandedId((prev) => (prev === id ? null : id));
  }, []);

  const handleClose = useCallback(() => {
    setExpandedId(null);
  }, []);

  const columns: ColumnDef<ShiftRow>[] = [
    {
      id: "Shift",
      accessorFn: (r) => r.typeName,
      enableHiding: false,
      header: ({ column }) => <DataTableColumnHeader column={column} title="Shift" className={columnHeaderClass} />,
      cell: ({ row }) => (
        <button
          type="button"
          className="font-medium text-court hover:underline text-left"
          onClick={() => handleToggle(row.original.id)}
        >
          {row.original.typeName}
        </button>
      ),
    },
    {
      id: "Date",
      accessorFn: (r) => r.dateMs,
      sortFn: "basic",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Date" className={columnHeaderClass} />,
      cell: ({ row }) => <span className="text-court/70">{row.original.date}</span>,
    },
    {
      id: "Time",
      accessorFn: (r) => r.time,
      header: ({ column }) => <DataTableColumnHeader column={column} title="Time" className={columnHeaderClass} />,
      cell: ({ row }) => <span className="text-court/70">{row.original.time}</span>,
    },
    {
      id: "Signups",
      accessorFn: (r) => r.filled,
      header: ({ column }) => <DataTableColumnHeader column={column} title="Signups" className={columnHeaderClass} />,
      cell: ({ row }) => {
        const { filled, max } = row.original;
        return (
          <div className="flex items-center gap-2 min-w-[120px]">
            {max !== null && max > 0 ? (
              <progress className="progress progress-primary w-16" value={filled} max={max} />
            ) : null}
            <span className="text-court/70 text-xs">
              {filled}
              {max !== null ? ` / ${max}` : " / capacity not specified"}
            </span>
          </div>
        );
      },
    },
    {
      id: "Published",
      accessorFn: (r) => (r.published ? 1 : 0),
      header: ({ column }) => <DataTableColumnHeader column={column} title="Published" className={columnHeaderClass} />,
      cell: ({ row }) =>
        row.original.published ? (
          <span className="badge badge-success badge-sm text-xs">Published</span>
        ) : (
          <span className="badge badge-ghost badge-sm text-xs">Draft</span>
        ),
    },
  ];

  const [globalFilter, setGlobalFilter] = useState<string>("");
  const [sorting, setSorting] = useState<SortingState>([{ id: "Date", desc: false }]);
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({});

  const table = useReactTable({
    data,
    columns,
    state: { globalFilter, sorting, columnVisibility },
    onGlobalFilterChange: setGlobalFilter,
    onSortingChange: setSorting,
    onColumnVisibilityChange: setColumnVisibility,
    globalFilterFn: (row, _columnId, value) => {
      const q = String(value).trim().toLowerCase();
      if (!q) return true;
      const r = row.original;
      return [r.typeName, r.date].some((s) => s.toLowerCase().includes(q));
    },
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageIndex: 0, pageSize: 20 } },
  });

  // Look up expanded row from filtered/sorted rows (not raw data) so roster
  // stays in sync when rows are hidden by the filter.
  const expandedRow = expandedId
    ? (table.getFilteredRowModel().rows.find((r) => r.original.id === expandedId)?.original ?? null)
    : null;

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <input
          type="text"
          placeholder="Filter by shift or date..."
          aria-label="Filter shifts by name or date"
          className="w-full max-w-sm rounded-md border border-court/20 bg-white px-3 py-2 text-sm"
          value={globalFilter}
          onChange={(e) => setGlobalFilter(e.target.value)}
        />
        <DataTableViewOptions table={table} className={viewOptionsClass} />
      </div>

      <DataTable
        table={table}
        columns={columns}
        className={tableClass}
        emptyCell={<span className="block py-5 text-center text-court/40">No shifts found.</span>}
      />

      <DataTablePagination table={table} pageSizeOptions={[10, 20, 50]} className={paginationClass} />

      {/* Expanded roster */}
      {expandedRow && (
        <div className="mt-6 rounded-lg border border-court/15 bg-white p-4">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="font-semibold text-court text-lg">Roster — {expandedRow.typeName}</h3>
            <button type="button" className="text-court/50 hover:text-court text-sm" onClick={handleClose}>
              Close
            </button>
          </div>
          <p className="mb-3 text-court/60 text-sm">
            {expandedRow.date}
            {expandedRow.time !== "—" ? ` · ${expandedRow.time}` : ""}
            {" · "}
            {expandedRow.filled}
            {expandedRow.max !== null ? ` / ${expandedRow.max}` : " / capacity not specified"} signed up
          </p>

          {expandedRow.signups.length === 0 ? (
            <p className="text-court/40 text-sm">No one signed up yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead className="bg-court/5">
                  <tr>
                    <th className="px-3 py-2 text-left font-medium text-court/70">Name</th>
                    <th className="px-3 py-2 text-left font-medium text-court/70">Status</th>
                    <th className="px-3 py-2 text-left font-medium text-court/70">Role</th>
                  </tr>
                </thead>
                <tbody>
                  {expandedRow.signups.map((s) => (
                    <tr key={s.userId} className="border-t border-court/10">
                      <td className="px-3 py-2 text-court">{s.name}</td>
                      <td className="px-3 py-2 text-court/70 capitalize">{s.status}</td>
                      <td className="px-3 py-2 text-court/70">{s.role}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
