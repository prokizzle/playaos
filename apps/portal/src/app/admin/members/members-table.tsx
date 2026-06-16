"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { DataTable } from "@playa-os/portal-ui/data-table/data-table";
import { DataTablePagination } from "@playa-os/portal-ui/data-table/data-table-pagination";
import { useDataTableInstance } from "@playa-os/portal-ui/hooks/use-data-table-instance";
import type { SortingState } from "@tanstack/react-table";

import { createColumns, SORT_COLUMN_MAP } from "./members-columns";
import { MembersFilters } from "./members-filters";
import { useHasActiveFilters, useMembersFilters } from "./use-members-filters";
import { useMembersQuery } from "./use-members-query";

interface MembersTableProps {
  roles: string[];
  statuses: string[];
}

export function MembersTable({ roles, statuses }: MembersTableProps) {
  const columns = useMemo(() => createColumns(roles, statuses), [roles, statuses]);

  const role = useMembersFilters((s) => s.role);
  const status = useMembersFilters((s) => s.status);
  const attending = useMembersFilters((s) => s.attending);
  const search = useMembersFilters((s) => s.search);
  const debouncedSearch = useMembersFilters((s) => s.debouncedSearch);
  const setRole = useMembersFilters((s) => s.setRole);
  const setStatus = useMembersFilters((s) => s.setStatus);
  const setAttending = useMembersFilters((s) => s.setAttending);
  const setSearch = useMembersFilters((s) => s.setSearch);
  const setDebouncedSearch = useMembersFilters((s) => s.setDebouncedSearch);
  const resetFilters = useMembersFilters((s) => s.resetFilters);
  const hasActiveFilters = useHasActiveFilters();

  // biome-ignore lint/correctness/useExhaustiveDependencies: intentional mount-only reset
  useEffect(() => {
    resetFilters();
  }, []);

  const [pagination, setPagination] = useState({ pageIndex: 0, pageSize: 20 });
  const [sorting, setSorting] = useState<SortingState>([]);

  const debounceRef = useRef<ReturnType<typeof setTimeout>>(null);
  useEffect(() => {
    debounceRef.current = setTimeout(() => setDebouncedSearch(search), 300);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [search, setDebouncedSearch]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: reset page on filter change
  useEffect(() => {
    setPagination((prev) => ({ ...prev, pageIndex: 0 }));
  }, [role, status, attending, debouncedSearch]);

  const sortBy = sorting[0] ? (SORT_COLUMN_MAP[sorting[0].id] ?? "created_at") : "created_at";
  const sortOrder = sorting[0] ? (sorting[0].desc ? "desc" : "asc") : "desc";

  const { data, isLoading, isPlaceholderData } = useMembersQuery({
    page: pagination.pageIndex,
    pageSize: pagination.pageSize,
    role,
    status,
    attending,
    search: debouncedSearch,
    sortBy,
    sortOrder,
  });

  const table = useDataTableInstance({
    data: data?.members ?? [],
    columns,
    enableRowSelection: false,
    manualPagination: true,
    manualSorting: true,
    rowCount: data?.total ?? 0,
    pagination,
    onPaginationChange: setPagination,
    onSortingChange: setSorting,
    sorting,
  });

  return (
    <div className="space-y-4">
      <div className="card bg-base-100 shadow">
        <div className="border-base-300 border-b p-6">
          <h2 className="font-semibold text-base-content text-lg">Filters</h2>
        </div>
        <div className="p-6">
          <MembersFilters
            roles={roles}
            statuses={statuses}
            role={role}
            status={status}
            attending={attending}
            search={search}
            hasActiveFilters={hasActiveFilters}
            onRoleChange={setRole}
            onStatusChange={setStatus}
            onAttendingChange={setAttending}
            onSearchChange={setSearch}
            onReset={resetFilters}
          />
        </div>
      </div>
      <div className={`card bg-base-100 shadow transition-opacity ${isPlaceholderData ? "opacity-60" : ""}`}>
        {isLoading ? (
          <div className="flex items-center justify-center p-12">
            <span className="loading loading-spinner loading-lg" />
          </div>
        ) : (
          <DataTable table={table} columns={columns} />
        )}
      </div>
      {!isLoading && <DataTablePagination table={table} />}
    </div>
  );
}
