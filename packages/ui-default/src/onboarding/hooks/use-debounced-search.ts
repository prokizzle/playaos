"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/** Discards requests superseded by typing, selection/reset, or unmount. */
export function useDebouncedSearch<T>(searchFn: (query: string) => Promise<T[]>) {
  const [query, updateQuery] = useState("");
  const [results, setResults] = useState<T[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const generation = useRef(0);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const search = useCallback(
    (value: string) => {
      const request = ++generation.current;
      updateQuery(value);
      setResults([]);
      setSearchError(null);
      setIsSearching(false);
      if (debounceRef.current) clearTimeout(debounceRef.current);
      if (!value.trim()) return;
      debounceRef.current = setTimeout(async () => {
        setIsSearching(true);
        try {
          const found = await searchFn(value);
          if (request === generation.current) setResults(found);
        } catch {
          if (request === generation.current) setSearchError("Search failed. Please try again.");
        } finally {
          if (request === generation.current) setIsSearching(false);
        }
      }, 300);
    },
    [searchFn],
  );
  useEffect(
    () => () => {
      generation.current++;
      if (debounceRef.current) clearTimeout(debounceRef.current);
    },
    [],
  );

  return { query, results, isSearching, searchError, search, setResults, setQuery: search };
}
