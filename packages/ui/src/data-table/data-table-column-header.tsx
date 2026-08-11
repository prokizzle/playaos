"use no memo";
"use client";

import { useState } from "react";

import type { LegacyColumn } from "@tanstack/react-table/legacy";
import type { RowData } from "@tanstack/table-core";
import { ArrowDown, ArrowUp, ChevronsUpDown, EyeOff } from "lucide-react";

export interface DataTableColumnHeaderProps<TData extends RowData, TValue>
  extends React.HTMLAttributes<HTMLDivElement> {
  column: LegacyColumn<TData, TValue>;
  title: string;
}

function getSortIcon(sort: "asc" | "desc" | false | undefined) {
  switch (sort) {
    case "desc":
      return <ArrowDown />;
    case "asc":
      return <ArrowUp />;
    default:
      return <ChevronsUpDown />;
  }
}

export function DataTableColumnHeader<TData extends RowData, TValue>({
  column,
  title,
  className,
  ...props
}: DataTableColumnHeaderProps<TData, TValue>) {
  const [dropdownOpen, setDropdownOpen] = useState(false);

  if (!column.getCanSort()) {
    return (
      <div className={className} {...props}>
        {title}
      </div>
    );
  }

  return (
    <div className={className} {...props}>
      <div data-open={dropdownOpen}>
        <button
          type="button"
          aria-expanded={dropdownOpen}
          aria-haspopup="listbox"
          onClick={() => setDropdownOpen(!dropdownOpen)}
        >
          <span>{title}</span>
          {getSortIcon(column.getIsSorted())}
        </button>
        {dropdownOpen && (
          <ul>
            <li>
              <button
                type="button"
                onClick={() => {
                  column.toggleSorting(false);
                  setDropdownOpen(false);
                }}
              >
                <ArrowUp />
                Asc
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() => {
                  column.toggleSorting(true);
                  setDropdownOpen(false);
                }}
              >
                <ArrowDown />
                Desc
              </button>
            </li>
            {column.getCanHide() && (
              <li>
                <button
                  type="button"
                  onClick={() => {
                    column.toggleVisibility(false);
                    setDropdownOpen(false);
                  }}
                >
                  <EyeOff />
                  Hide
                </button>
              </li>
            )}
          </ul>
        )}
      </div>
    </div>
  );
}
