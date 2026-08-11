"use client";
"use no memo";

import { useState } from "react";

import type { LegacyReactTable } from "@tanstack/react-table/legacy";
import type { RowData } from "@tanstack/table-core";
import { Settings2 } from "lucide-react";

export interface DataTableViewOptionsProps<TData extends RowData> {
  table: LegacyReactTable<TData>;
  className?: string;
}

export function DataTableViewOptions<TData extends RowData>({ table, className }: DataTableViewOptionsProps<TData>) {
  const [dropdownOpen, setDropdownOpen] = useState(false);

  return (
    <div className={className} data-open={dropdownOpen}>
      <button type="button" onClick={() => setDropdownOpen(!dropdownOpen)}>
        <Settings2 />
        View
      </button>
      {dropdownOpen && (
        <div>
          <p>Toggle columns</p>
          {table
            .getAllColumns()
            .filter((column) => typeof column.accessorFn !== "undefined" && column.getCanHide())
            .map((column) => (
              <label key={column.id}>
                <input
                  type="checkbox"
                  checked={column.getIsVisible()}
                  onChange={(e) => column.toggleVisibility(e.target.checked)}
                />
                <span>{column.id}</span>
              </label>
            ))}
        </div>
      )}
    </div>
  );
}
