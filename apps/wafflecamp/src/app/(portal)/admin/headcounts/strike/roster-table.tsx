"use client";

import { useEffect, useState } from "react";

import Link from "next/link";

import type { LegacyColumnDef } from "@tanstack/react-table/legacy";

import { DataTable } from "@/components/data-table/data-table";
import { DataTablePagination } from "@/components/data-table/data-table-pagination";
import { useDataTableInstance } from "@/hooks/use-data-table-instance";
import { formatCompactDate, formatShortDate } from "@/lib/utils/date-format";

export interface StrikeMember {
  id: string;
  name: string | null;
  arrival_date: string | null;
  departure_date: string | null;
  is_strike: boolean;
}

const dimmed = (missingDate: boolean) => (missingDate ? "opacity-50" : "");

const columns: LegacyColumnDef<StrikeMember>[] = [
  {
    accessorKey: "name",
    header: "Name",
    cell: ({ row }) => {
      const missing = !row.original.departure_date;
      return (
        <div className={dimmed(missing)}>
          <Link href={`/admin/members/${row.original.id}`} className="link font-medium">
            {row.original.name}
          </Link>
          <div className="text-base-content/50 text-xs sm:hidden">
            {row.original.departure_date ? formatCompactDate(row.original.departure_date) : "No departure date"}
          </div>
        </div>
      );
    },
  },
  {
    accessorKey: "arrival_date",
    header: "Arrival",
    meta: { className: "hidden sm:table-cell" },
    cell: ({ row }) => (
      <span className={`text-sm ${dimmed(!row.original.departure_date)}`}>
        {row.original.arrival_date ? formatShortDate(row.original.arrival_date) : "—"}
      </span>
    ),
  },
  {
    accessorKey: "departure_date",
    header: "Departure",
    meta: { className: "hidden sm:table-cell" },
    cell: ({ row }) => {
      const missing = !row.original.departure_date;
      return (
        <span className={`text-sm ${missing ? "text-base-content/50 italic" : ""} ${dimmed(missing)}`}>
          {row.original.departure_date ? formatShortDate(row.original.departure_date) : "No date set"}
        </span>
      );
    },
  },
  {
    accessorKey: "is_strike",
    header: "Flag",
    enableSorting: false,
    cell: ({ row }) => (
      <span className={dimmed(!row.original.departure_date)}>
        {row.original.is_strike ? <span className="badge badge-info badge-sm">Strike</span> : null}
      </span>
    ),
  },
];

interface StrikeRosterTableProps {
  members: StrikeMember[];
}

export function StrikeRosterTable({ members }: StrikeRosterTableProps) {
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
        <label className="fieldset-legend sr-only" htmlFor="strike-search">
          Search
        </label>
        <input
          id="strike-search"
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
