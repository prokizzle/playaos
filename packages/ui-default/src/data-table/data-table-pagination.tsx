import type { DataTablePaginationProps } from "@playaos/ui";
import { DataTablePagination as HeadlessDataTablePagination } from "@playaos/ui";
import type { RowData } from "@tanstack/table-core";

import { cn } from "../lib/cn.js";

export type { DataTablePaginationProps };

export function DataTablePagination<TData extends RowData>({ className, ...props }: DataTablePaginationProps<TData>) {
  return (
    <HeadlessDataTablePagination
      className={cn(
        "flex items-center justify-between px-2 py-3 text-gray-600 text-sm",
        "[&>div:first-child]:text-gray-500",
        "[&>div:last-child]:flex [&>div:last-child]:items-center [&>div:last-child]:gap-4",
        "[&_label]:text-gray-500 [&_label]:text-xs",
        "[&_select]:rounded [&_select]:border [&_select]:border-gray-200 [&_select]:bg-white [&_select]:px-2 [&_select]:py-1 [&_select]:text-sm",
        "[&_button:disabled]:pointer-events-none [&_button:disabled]:opacity-40 [&_button:hover]:bg-gray-50 [&_button]:inline-flex [&_button]:h-11 [&_button]:w-11 [&_button]:items-center [&_button]:justify-center [&_button]:rounded [&_button]:border [&_button]:border-gray-200 [&_button]:bg-white [&_button]:transition-colors",
        "[&_svg]:h-4 [&_svg]:w-4",
        className,
      )}
      {...props}
    />
  );
}
