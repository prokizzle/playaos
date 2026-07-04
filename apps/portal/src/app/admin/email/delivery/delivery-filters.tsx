"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { buildDeliveryQuery } from "./delivery-filters-helpers";

/**
 * Date-range + recipient-search filters for the delivery dashboard. The URL
 * (`useSearchParams`) is the source of truth — inputs resync whenever it changes
 * from outside this component (status tab, pagination, browser back/forward).
 * Pushes `?from=&to=&q=` preserving the active status and resetting to page 1.
 */
export function DeliveryFilters({ showSearch = true }: { showSearch?: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const paramsKey = params.toString();
  const status = params.get("status") ?? "";
  const urlFrom = params.get("from") ?? "";
  const urlTo = params.get("to") ?? "";
  const urlQ = params.get("q") ?? "";

  const [fromVal, setFromVal] = useState(urlFrom);
  const [toVal, setToVal] = useState(urlTo);
  const [search, setSearch] = useState(urlQ);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearPending = useCallback(() => {
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
  }, []);

  // Any URL change (tab/pagination/back-forward) resyncs the inputs and cancels a
  // pending debounce so it can't fire a stale router.push for the previous tab.
  // biome-ignore lint/correctness/useExhaustiveDependencies: resync is keyed on the URL string
  useEffect(() => {
    setFromVal(urlFrom);
    setToVal(urlTo);
    setSearch(urlQ);
    clearPending();
  }, [paramsKey, clearPending]);

  // Drop any pending debounce on unmount.
  useEffect(() => clearPending, [clearPending]);

  const pushFilters = useCallback(
    (next: { from?: string; to?: string; q?: string }) => {
      const qs = buildDeliveryQuery({
        status,
        from: next.from ?? fromVal,
        to: next.to ?? toVal,
        q: next.q ?? search,
      });
      router.push(`${pathname}?${qs}`);
    },
    [router, pathname, status, fromVal, toVal, search],
  );

  const onSearchChange = (value: string) => {
    setSearch(value);
    clearPending();
    debounceRef.current = setTimeout(() => pushFilters({ q: value }), 300);
  };

  // Date changes apply immediately and cancel a pending search debounce (the push
  // already carries the current search value, so the debounce would only duplicate it).
  const onFromChange = (value: string) => {
    setFromVal(value);
    clearPending();
    pushFilters({ from: value });
  };
  const onToChange = (value: string) => {
    setToVal(value);
    clearPending();
    pushFilters({ to: value });
  };

  return (
    <div className="flex flex-wrap items-end gap-3">
      <label className="flex flex-col gap-1">
        <span className="text-base-content/60 text-xs">From</span>
        <input
          type="date"
          value={fromVal}
          onChange={(e) => onFromChange(e.target.value)}
          aria-label="Filter from date"
          className="input input-bordered input-sm"
        />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-base-content/60 text-xs">To</span>
        <input
          type="date"
          value={toVal}
          onChange={(e) => onToChange(e.target.value)}
          aria-label="Filter to date"
          className="input input-bordered input-sm"
        />
      </label>
      {showSearch && (
        <input
          type="search"
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="Search recipient…"
          aria-label="Search by recipient"
          className="input input-bordered input-sm w-full max-w-xs"
        />
      )}
    </div>
  );
}
