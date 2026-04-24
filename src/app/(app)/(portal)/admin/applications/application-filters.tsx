"use client";

import { useCallback, useState, useTransition } from "react";

import { useRouter, useSearchParams } from "next/navigation";

import { Filter, Flame, Search, Users, X } from "lucide-react";

interface ApplicationFiltersProps {
  initialSearch: string;
  initialVirginBurner?: boolean;
  initialHasReferral?: boolean;
  currentStatus: string;
}

export function ApplicationFilters({
  initialSearch,
  initialVirginBurner,
  initialHasReferral,
  currentStatus: _currentStatus,
}: ApplicationFiltersProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();
  const [search, setSearch] = useState(initialSearch);
  const [showFilters, setShowFilters] = useState(false);

  const updateParams = useCallback(
    (updates: Record<string, string | undefined>) => {
      const params = new URLSearchParams(searchParams.toString());

      for (const [key, value] of Object.entries(updates)) {
        if (value === undefined || value === "") {
          params.delete(key);
        } else {
          params.set(key, value);
        }
      }

      startTransition(() => {
        router.push(`/admin/applications?${params.toString()}`);
      });
    },
    [router, searchParams],
  );

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    updateParams({ search: search || undefined });
  };

  const clearSearch = () => {
    setSearch("");
    updateParams({ search: undefined });
  };

  const toggleVirginBurner = () => {
    const newValue = initialVirginBurner === true ? undefined : true;
    updateParams({ virginBurner: newValue?.toString() });
  };

  const toggleHasReferral = () => {
    const newValue = initialHasReferral === true ? undefined : true;
    updateParams({ hasReferral: newValue?.toString() });
  };

  const clearAllFilters = () => {
    setSearch("");
    updateParams({
      search: undefined,
      virginBurner: undefined,
      hasReferral: undefined,
    });
  };

  const hasActiveFilters = initialVirginBurner !== undefined || initialHasReferral !== undefined || initialSearch;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        {/* Search input */}
        <form onSubmit={handleSearchSubmit} className="relative">
          <input
            type="text"
            placeholder="Search name or email..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="input input-bordered input-sm w-48 bg-base-200 pr-8 pl-8"
          />
          <Search className="-translate-y-1/2 absolute top-1/2 left-2 h-4 w-4 text-base-content/40" />
          {search && (
            <button type="button" onClick={clearSearch} className="-translate-y-1/2 absolute top-1/2 right-2">
              <X className="h-4 w-4 text-base-content/40 hover:text-base-content" />
            </button>
          )}
        </form>

        {/* Filter toggle */}
        <button
          type="button"
          onClick={() => setShowFilters(!showFilters)}
          className={`btn btn-sm btn-ghost gap-1 ${hasActiveFilters ? "text-primary" : ""}`}
        >
          <Filter className="h-4 w-4" />
          Filters
          {hasActiveFilters && <span className="badge badge-primary badge-sm">!</span>}
        </button>

        {isPending && <span className="loading loading-spinner loading-xs" />}
      </div>

      {/* Filter chips */}
      {showFilters && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={toggleVirginBurner}
            className={`btn btn-xs ${initialVirginBurner ? "btn-primary" : "btn-outline"}`}
          >
            <Flame className="h-3.5 w-3.5" /> Virgin Burners
          </button>

          <button
            type="button"
            onClick={toggleHasReferral}
            className={`btn btn-xs ${initialHasReferral ? "btn-primary" : "btn-outline"}`}
          >
            <Users className="h-3.5 w-3.5" /> Has Referral
          </button>

          {hasActiveFilters && (
            <button type="button" onClick={clearAllFilters} className="btn btn-xs btn-ghost text-error">
              Clear all
            </button>
          )}
        </div>
      )}
    </div>
  );
}
