"use client";
"use no memo";

import { useState } from "react";

import type { LegacyReactTable } from "@tanstack/react-table/legacy";
import type { RowData } from "@tanstack/table-core";
import { Settings2 } from "lucide-react";

interface DataTableViewOptionsProps<TData extends RowData> {
  table: LegacyReactTable<TData>;
}

export function DataTableViewOptions<TData extends RowData>({ table }: DataTableViewOptionsProps<TData>) {
  const [dropdownOpen, setDropdownOpen] = useState(false);

  return (
    <div className="dropdown dropdown-end">
      <button
        type="button"
        className="btn btn-outline btn-sm ml-auto hidden h-8 lg:flex"
        onClick={() => setDropdownOpen(!dropdownOpen)}
      >
        <Settings2 />
        View
      </button>
      {dropdownOpen && (
        <div className="dropdown-content z-10 w-[150px] rounded-box bg-base-100 p-2 shadow">
          <p className="px-2 py-1 font-semibold text-sm">Toggle columns</p>
          <div className="divider my-1" />
          {table
            .getAllColumns()
            .filter((column) => typeof column.accessorFn !== "undefined" && column.getCanHide())
            .map((column) => {
              return (
                <label key={column.id} className="flex cursor-pointer items-center gap-2 px-2 py-1 capitalize">
                  <input
                    type="checkbox"
                    className="checkbox checkbox-sm"
                    checked={column.getIsVisible()}
                    onChange={(e) => column.toggleVisibility(e.target.checked)}
                  />
                  <span className="text-sm">{column.id}</span>
                </label>
              );
            })}
        </div>
      )}
    </div>
  );
}
