"use client";

import { type ReactNode, useId } from "react";

import { cn } from "./lib/cn.js";

export interface AdminMemberRosterProps<T extends { id: string }> {
  search: { value: string; onChange: (value: string) => void; placeholder?: string };
  filters: {
    id: string;
    label: string;
    value: string;
    options: { value: string; label: string }[];
    onChange: (value: string) => void;
  }[];
  onClear?: () => void;
  rows: readonly T[];
  loading?: boolean;
  refreshing?: boolean;
  error?: string | null;
  onRetry?: () => void;
  filtered?: boolean;
  renderMobileRow?: (row: T) => ReactNode;
  desktopTable: ReactNode;
  pagination?: ReactNode;
  loadingMobile?: ReactNode;
  loadingDesktop?: ReactNode;
  emptyText?: string;
  emptyFilteredText?: string;
}

/** Controlled presentation: the host owns queries, authorization, columns and mutations. */
export function AdminMemberRoster<T extends { id: string }>({
  search,
  filters,
  onClear,
  rows,
  loading,
  refreshing,
  error,
  onRetry,
  filtered,
  renderMobileRow,
  desktopTable,
  pagination,
  loadingMobile,
  loadingDesktop,
  emptyText = "No members yet.",
  emptyFilteredText = "No members match your filters.",
}: AdminMemberRosterProps<T>) {
  const prefix = useId();
  return (
    <div className="space-y-4" aria-busy={loading || refreshing || undefined}>
      <div className="card bg-base-100 p-4 shadow sm:p-6">
        <div className="grid grid-cols-1 gap-3 sm:flex sm:flex-wrap sm:gap-4">
          <fieldset className="fieldset">
            <label className="fieldset-legend sr-only" htmlFor={`${prefix}-search`}>
              Search
            </label>
            <input
              id={`${prefix}-search`}
              type="text"
              placeholder={search.placeholder ?? "Search name or email..."}
              value={search.value}
              onChange={(event) => search.onChange(event.target.value)}
              className="input input-bordered w-full bg-base-200 sm:w-48"
            />
          </fieldset>
          <div className="grid grid-cols-2 gap-3 sm:contents">
            {filters.map((filter, index) => (
              <fieldset key={filter.id} className="fieldset">
                <label className="fieldset-legend sr-only" htmlFor={`${prefix}-${filter.id}`}>
                  {filter.label}
                </label>
                <select
                  id={`${prefix}-${filter.id}`}
                  value={filter.value}
                  onChange={(event) => filter.onChange(event.target.value)}
                  className={cn("select select-bordered w-full bg-base-200", index === 0 ? "sm:w-44" : "sm:w-36")}
                >
                  {filter.options.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </fieldset>
            ))}
          </div>
          {filtered && onClear && (
            <button type="button" className="btn btn-outline" onClick={onClear}>
              Clear
            </button>
          )}
        </div>
      </div>
      {error ? (
        <div role="alert" className="card bg-base-100 shadow">
          <div className="card-body">
            <p>{error}</p>
            {onRetry && (
              <button type="button" className="btn btn-outline" onClick={onRetry}>
                Retry loading members
              </button>
            )}
          </div>
        </div>
      ) : (
        <>
          {renderMobileRow && (
            <div className={cn("transition-opacity sm:hidden", refreshing && "opacity-60")}>
              {loading ? (
                (loadingMobile ?? <p role="status">Loading members…</p>)
              ) : rows.length === 0 ? (
                <div className="card bg-base-100 shadow">
                  <div className="card-body p-8 text-center">{filtered ? emptyFilteredText : emptyText}</div>
                </div>
              ) : (
                <div className="space-y-2">
                  {rows.map((row) => (
                    <div key={row.id}>{renderMobileRow(row)}</div>
                  ))}
                </div>
              )}
            </div>
          )}
          <div
            className={cn(
              "card overflow-visible bg-base-100 shadow transition-opacity",
              renderMobileRow && "hidden sm:block",
              refreshing && "opacity-60",
            )}
          >
            {loading ? (loadingDesktop ?? <p role="status">Loading members…</p>) : desktopTable}
          </div>
          {!loading && pagination}
        </>
      )}
    </div>
  );
}
