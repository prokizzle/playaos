"use no memo";
import * as React from "react";

import {
  type ColumnDef,
  type ColumnFiltersState,
  getCoreRowModel,
  getFacetedRowModel,
  getFacetedUniqueValues,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  type SortingState,
  useReactTable,
  type VisibilityState,
} from "@tanstack/react-table";

type UseDataTableInstanceProps<TData, TValue> = {
  data: TData[];
  columns: ColumnDef<TData, TValue>[];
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
};

export function useDataTableInstance<TData, TValue>({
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
  const [columnVisibility, setColumnVisibility] = React.useState<VisibilityState>({});
  const [columnFilters, setColumnFilters] = React.useState<ColumnFiltersState>([]);
  const [internalSorting, setInternalSorting] = React.useState<SortingState>([]);
  const sorting = externalSorting ?? internalSorting;
  const [internalPagination, setInternalPagination] = React.useState({
    pageIndex: defaultPageIndex ?? 0,
    pageSize: defaultPageSize ?? 10,
  });
  const pagination = externalPagination ?? internalPagination;

  const handlePaginationChange: typeof setInternalPagination = React.useCallback(
    (updater) => {
      if (externalPagination && onExternalPaginationChange) {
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
    [externalPagination, onExternalPaginationChange],
  );

  const handleSortingChange: typeof setInternalSorting = React.useCallback(
    (updater) => {
      const setter = onExternalSortingChange ? onExternalSortingChange : setInternalSorting;
      if (typeof updater === "function") {
        setter(updater(sorting));
      } else {
        setter(updater);
      }
    },
    [onExternalSortingChange, sorting],
  );

  const table = useReactTable({
    data,
    columns,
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
    getRowId: getRowId ?? ((row) => (row as { id: string | number }).id.toString()),
    onRowSelectionChange: setRowSelection,
    onSortingChange: handleSortingChange,
    onColumnFiltersChange: setColumnFilters,
    onColumnVisibilityChange: setColumnVisibility,
    onPaginationChange: handlePaginationChange,
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    ...(manualPagination ? {} : { getPaginationRowModel: getPaginationRowModel() }),
    ...(manualSorting ? {} : { getSortedRowModel: getSortedRowModel() }),
    getFacetedRowModel: getFacetedRowModel(),
    getFacetedUniqueValues: getFacetedUniqueValues(),
  });

  return table;
}
