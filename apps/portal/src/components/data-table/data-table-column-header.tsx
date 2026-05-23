import { type HTMLAttributes, useState } from "react";

import { cn } from "@playa-os/portal-ui/lib/utils";
import type { Column } from "@tanstack/react-table";
import { ArrowDown, ArrowUp, ChevronsUpDown, EyeOff } from "lucide-react";

interface DataTableColumnHeaderProps<TData, TValue> extends HTMLAttributes<HTMLDivElement> {
  column: Column<TData, TValue>;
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

export function DataTableColumnHeader<TData, TValue>({
  column,
  title,
  className,
}: DataTableColumnHeaderProps<TData, TValue>) {
  const [dropdownOpen, setDropdownOpen] = useState(false);

  if (!column.getCanSort()) {
    return <div className={cn(className)}>{title}</div>;
  }

  return (
    <div className={cn("flex items-center space-x-2", className)}>
      <div className="dropdown">
        <button type="button" className="btn btn-ghost btn-sm -ml-3 h-8" onClick={() => setDropdownOpen(!dropdownOpen)}>
          <span>{title}</span>
          {getSortIcon(column.getIsSorted())}
        </button>
        {dropdownOpen && (
          <ul className="menu dropdown-content z-[60] w-40 rounded-box bg-base-100 p-2 shadow">
            <li>
              <button
                type="button"
                onClick={() => {
                  column.toggleSorting(false);
                  setDropdownOpen(false);
                }}
              >
                <ArrowUp className="size-3.5 text-base-content/70" />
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
                <ArrowDown className="size-3.5 text-base-content/70" />
                Desc
              </button>
            </li>
            {column.columnDef.enableHiding !== false && (
              <>
                <li className="divider my-1" />
                <li>
                  <button
                    type="button"
                    onClick={() => {
                      column.toggleVisibility(false);
                      setDropdownOpen(false);
                    }}
                  >
                    <EyeOff className="size-3.5 text-base-content/70" />
                    Hide
                  </button>
                </li>
              </>
            )}
          </ul>
        )}
      </div>
    </div>
  );
}
