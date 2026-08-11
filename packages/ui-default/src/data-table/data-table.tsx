import type { DataTableProps } from "@playaos/ui";
import { DataTable as HeadlessDataTable } from "@playaos/ui";
import type { RowData } from "@tanstack/table-core";

import { cn } from "../lib/cn.js";

export type { DataTableProps };

export function DataTable<TData extends RowData, TValue>({ className, ...props }: DataTableProps<TData, TValue>) {
  return (
    <HeadlessDataTable
      className={cn(
        "w-full overflow-auto rounded-md border border-gray-200",
        "[&_table]:w-full [&_table]:caption-bottom [&_table]:text-sm",
        "[&_thead]:border-b [&_thead]:bg-gray-50",
        "[&_th]:h-10 [&_th]:px-4 [&_th]:text-left [&_th]:align-middle [&_th]:font-medium [&_th]:text-gray-500",
        "[&_tbody_tr:hover]:bg-gray-50/50 [&_tbody_tr]:border-b [&_tbody_tr]:transition-colors",
        "[&_tbody_tr[data-state=selected]]:bg-gray-100",
        "[&_td]:px-4 [&_td]:py-3 [&_td]:align-middle",
        "[&_tbody_tr:last-child]:border-0",
        className,
      )}
      {...props}
    />
  );
}
