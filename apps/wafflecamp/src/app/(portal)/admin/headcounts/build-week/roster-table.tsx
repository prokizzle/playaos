"use client";

import { useEffect, useState } from "react";

import Link from "next/link";

import type { LegacyColumnDef } from "@tanstack/react-table/legacy";

import { DataTable } from "@/components/data-table/data-table";
import { DataTablePagination } from "@/components/data-table/data-table-pagination";
import { useDataTableInstance } from "@/hooks/use-data-table-instance";
import { formatCompactDate, formatShortDate } from "@/lib/utils/date-format";

export interface BuildWeekMember {
  id: string;
  name: string | null;
  arrival_date: string | null;
  departure_date: string | null;
  is_build_week: boolean;
}

const dimmed = (missingDate: boolean) => (missingDate ? "opacity-50" : "");

const columns: LegacyColumnDef<BuildWeekMember>[] = [
  {
    accessorKey: "name",
    header: "Name",
    cell: ({ row }) => {
      const missing = !row.original.arrival_date;
      return (
        <div className={dimmed(missing)}>
          <Link href={`/admin/members/${row.original.id}`} className="link font-medium">
            {row.original.name}
          </Link>
          <div className="text-base-content/50 text-xs sm:hidden">
            {row.original.arrival_date ? formatCompactDate(row.original.arrival_date) : "No arrival date"}
          </div>
        </div>
      );
    },
  },
  {
    accessorKey: "arrival_date",
    header: "Arrival",
    meta: { className: "hidden sm:table-cell" },
    cell: ({ row }) => {
      const missing = !row.original.arrival_date;
      return (
        <span className={`text-sm ${missing ? "text-base-content/50 italic" : ""} ${dimmed(missing)}`}>
          {row.original.arrival_date ? formatShortDate(row.original.arrival_date) : "No date set"}
        </span>
      );
    },
  },
  {
    accessorKey: "departure_date",
    header: "Departure",
    meta: { className: "hidden sm:table-cell" },
    cell: ({ row }) => (
      <span className={`text-sm ${dimmed(!row.original.arrival_date)}`}>
        {row.original.departure_date ? formatShortDate(row.original.departure_date) : "—"}
      </span>
    ),
  },
  {
    accessorKey: "is_build_week",
    header: "Flag",
    enableSorting: false,
    cell: ({ row }) => (
      <span className={dimmed(!row.original.arrival_date)}>
        {row.original.is_build_week ? <span className="badge badge-warning badge-sm">Build</span> : null}
      </span>
    ),
  },
];

interface BuildWeekRosterTableProps {
  members: BuildWeekMember[];
}

export function BuildWeekRosterTable({ members }: BuildWeekRosterTableProps) {
  const [search, setSearch] = useState("");

  const table = useDataTableInstance({
    data: members,
    columns,
    enableRowSelection: false,
  });

  useEffect(() => {
    table.getColumn("name")?.setFilterValue(search || undefined);
  }, [search, table]);

  return (
    <div className="space-y-4">
      <fieldset className="fieldset">
        <label className="fieldset-legend sr-only" htmlFor="build-week-search">
          Search
        </label>
        <input
          id="build-week-search"
          type="text"
          placeholder="Search by name..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="input input-bordered w-full bg-base-200 sm:w-64"
        />
      </fieldset>
      <DataTable table={table} columns={columns} />
      <DataTablePagination table={table} />
    </div>
  );
}
