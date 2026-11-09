"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { DataTable } from "@playa-os/portal-ui/data-table/data-table";
import { DataTablePagination } from "@playa-os/portal-ui/data-table/data-table-pagination";
import { useDataTableInstance } from "@playa-os/portal-ui/hooks/use-data-table-instance";
import type { SortingState } from "@tanstack/table-core";

import { createColumns, SORT_COLUMN_MAP } from "./members-columns";
import { MembersFilters } from "./members-filters";
import { MembersMobileCard } from "./members-mobile-card";
import { useHasActiveFilters, useMembersFilters } from "./use-members-filters";
import { useMembersQuery } from "./use-members-query";

interface MembersTableProps {
  roles: string[];
  statuses: string[];
  /** The page's rendered scope token, or null when the scope cannot render (ADR-132). */
  scopeToken: string | null;
}

export function MembersTable({ roles, statuses, scopeToken }: MembersTableProps) {
  const columns = useMemo(() => createColumns(roles, statuses, scopeToken), [roles, statuses, scopeToken]);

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
  // PLA-347: stack of keyset cursors for next/prev (index 0 = first page, null cursor).
  const [cursorStack, setCursorStack] = useState<(string | null)[]>([null]);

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
    setCursorStack([null]);
  }, [role, status, attending, debouncedSearch, sorting, scopeToken]);

  const sortBy = sorting[0] ? (SORT_COLUMN_MAP[sorting[0].id] ?? "created_at") : "created_at";
  const sortOrder = sorting[0] ? (sorting[0].desc ? "desc" : "asc") : "desc";

  const { data, isLoading, isPlaceholderData } = useMembersQuery({
    scopeToken,
    page: pagination.pageIndex,
    pageSize: pagination.pageSize,
    cursor: cursorStack[pagination.pageIndex] ?? null,
    role,
    status,
    attending,
    search: debouncedSearch,
    sortBy,
    sortOrder,
  });

  // When a page loads with nextCursor, remember it for the following page.
  useEffect(() => {
    if (!data?.nextCursor) return;
    setCursorStack((stack) => {
      const nextIndex = pagination.pageIndex + 1;
      if (stack[nextIndex] === data.nextCursor) return stack;
      const copy = stack.slice(0, nextIndex);
      copy[nextIndex] = data.nextCursor;
      return copy;
    });
  }, [data?.nextCursor, pagination.pageIndex]);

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
      <div className="card bg-base-100 p-4 shadow sm:p-6">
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
      {isLoading ? (
        <div className="card flex items-center justify-center bg-base-100 p-12 shadow">
          <span className="loading loading-spinner loading-lg" />
        </div>
      ) : (
        <>
          {/* Mobile: card layout */}
          <div className={`space-y-3 transition-opacity md:hidden ${isPlaceholderData ? "opacity-60" : ""}`}>
            {(data?.members ?? []).length === 0 ? (
              <div className="card flex items-center justify-center bg-base-100 p-8 text-base-content/60 shadow">
                No results.
              </div>
            ) : (
              (data?.members ?? []).map((member) => (
                <MembersMobileCard
                  key={member.id}
                  member={member}
                  roles={roles}
                  statuses={statuses}
                  scopeToken={scopeToken}
                />
              ))
            )}
          </div>
          {/* Desktop: table layout. overflow-visible lets per-row action dropdowns escape the card. */}
          <div
            className={`card hidden overflow-visible bg-base-100 shadow transition-opacity md:block ${isPlaceholderData ? "opacity-60" : ""}`}
          >
            <DataTable table={table} columns={columns} overflowVisible />
          </div>
        </>
      )}
      {!isLoading && <DataTablePagination table={table} />}
    </div>
  );
}
