"use no memo";
import * as React from "react";

import {
  getCoreRowModel,
  getExpandedRowModel,
  getFacetedRowModel,
  getFacetedUniqueValues,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  type LegacyColumnDef,
  useLegacyTable,
} from "@tanstack/react-table/legacy";
import type { ColumnFiltersState, ColumnVisibilityState, RowData, SortingState } from "@tanstack/table-core";

interface UseDataTableInstanceProps<TData extends RowData, TValue = unknown> {
  data: TData[];
  columns: LegacyColumnDef<TData, TValue>[];
  enableRowSelection?: boolean;
  defaultPageIndex?: number;
  defaultPageSize?: number;
  getRowId?: (row: TData, index: number) => string;
  manualPagination?: boolean;
  manualSorting?: boolean;
  rowCount?: number;
  pagination?: { pageIndex: number; pageSize: number };
  onPaginationChange?: (pagination: { pageIndex: number; pageSize: number }) => void;
  onSortingChange?: (sorting: SortingState) => void;
  sorting?: SortingState;
}

export function useDataTableInstance<TData extends RowData, TValue = unknown>({
  data,
  columns,
  enableRowSelection = true,
  defaultPageIndex,
  defaultPageSize,
  getRowId,
  manualPagination,
  manualSorting,
  rowCount,
  pagination: externalPagination,
  onPaginationChange: onExternalPaginationChange,
  onSortingChange: onExternalSortingChange,
  sorting: externalSorting,
}: UseDataTableInstanceProps<TData, TValue>) {
  const [rowSelection, setRowSelection] = React.useState({});
  const [columnVisibility, setColumnVisibility] = React.useState<ColumnVisibilityState>({});
  const [columnFilters, setColumnFilters] = React.useState<ColumnFiltersState>([]);
  const [internalSorting, setInternalSorting] = React.useState<SortingState>([]);
  const hasExternalSorting = externalSorting !== undefined && onExternalSortingChange !== undefined;
  const sorting = hasExternalSorting ? externalSorting : internalSorting;
  const [internalPagination, setInternalPagination] = React.useState({
    pageIndex: defaultPageIndex ?? 0,
    pageSize: defaultPageSize ?? 10,
  });
  const hasExternalPagination = externalPagination !== undefined && onExternalPaginationChange !== undefined;
  const pagination = hasExternalPagination ? externalPagination : internalPagination;

  const handlePaginationChange: typeof setInternalPagination = React.useCallback(
    (updater) => {
      if (hasExternalPagination) {
        const next = typeof updater === "function" ? updater(externalPagination) : updater;
        onExternalPaginationChange(next);
      } else {
        setInternalPagination((prev) => {
          const next = typeof updater === "function" ? updater(prev) : updater;
          if (onExternalPaginationChange) {
            onExternalPaginationChange(next);
          }
          return next;
        });
      }
    },
    [externalPagination, hasExternalPagination, onExternalPaginationChange],
  );

  const handleSortingChange: typeof setInternalSorting = React.useCallback(
    (updater) => {
      if (hasExternalSorting) {
        const next = typeof updater === "function" ? updater(externalSorting) : updater;
        onExternalSortingChange(next);
        return;
      }

      setInternalSorting((prev) => {
        const next = typeof updater === "function" ? updater(prev) : updater;
        onExternalSortingChange?.(next);
        return next;
      });
    },
    [externalSorting, hasExternalSorting, onExternalSortingChange],
  );

  const table = useLegacyTable({
    data,
    columns: columns as LegacyColumnDef<TData, unknown>[],
    state: {
      sorting,
      columnVisibility,
      rowSelection,
      columnFilters,
      pagination,
    },
    autoResetPageIndex: false,
    enableRowSelection,
    manualPagination,
    manualSorting,
    rowCount,
    getRowId:
      getRowId ??
      ((row, index) => {
        const id = (row as { id?: string | number | null }).id;
        return id != null ? String(id) : String(index);
      }),
    onRowSelectionChange: setRowSelection,
    onSortingChange: handleSortingChange,
    onColumnFiltersChange: setColumnFilters,
    onColumnVisibilityChange: setColumnVisibility,
    onPaginationChange: handlePaginationChange,
    getCoreRowModel: getCoreRowModel(),
    getExpandedRowModel: getExpandedRowModel<TData>(),
    getFilteredRowModel: getFilteredRowModel(),
    ...(manualPagination ? {} : { getPaginationRowModel: getPaginationRowModel<TData>() }),
    ...(manualSorting ? {} : { getSortedRowModel: getSortedRowModel<TData>() }),
    getFacetedRowModel: getFacetedRowModel(),
    getFacetedUniqueValues: getFacetedUniqueValues(),
  });

  return table;
}
