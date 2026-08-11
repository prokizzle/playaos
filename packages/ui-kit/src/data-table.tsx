import type { DataTableProps } from "@playaos/ui-default";
import { DataTable as DefaultDataTable } from "@playaos/ui-default";
import type { RowData } from "@tanstack/table-core";

import { cn } from "./lib/cn.js";

export type { DataTableProps };

export function DataTable<TData extends RowData, TValue>({ className, ...props }: DataTableProps<TData, TValue>) {
  return (
    <DefaultDataTable
      className={cn(
        "border-[var(--playaos-color-border)]",
        "[&_thead]:bg-[var(--playaos-color-muted)]",
        "[&_th]:text-[var(--playaos-color-muted-foreground)]",
        "[&_tbody_tr:hover]:bg-[var(--playaos-color-muted)]",
        "[&_tbody_tr[data-state=selected]]:bg-[var(--playaos-color-accent)]",
        className,
      )}
      {...props}
    />
  );
}
