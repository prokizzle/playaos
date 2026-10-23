"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { MemberSearchResult } from "../shelter-wizard.types";

export function useMemberSearch(searchFn: (query: string) => Promise<MemberSearchResult[]>) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<MemberSearchResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const search = useCallback(
    (q: string) => {
      setQuery(q);
      if (debounceRef.current) clearTimeout(debounceRef.current);
      if (!q.trim()) {
        setResults([]);
        return;
      }
      debounceRef.current = setTimeout(async () => {
        setIsSearching(true);
        setSearchError(null);
        try {
          const found = await searchFn(q);
          setResults(found);
        } catch {
          setSearchError("Search failed. Please try again.");
          setResults([]);
        } finally {
          setIsSearching(false);
        }
      }, 300);
    },
    [searchFn],
  );

  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  return { query, results, isSearching, searchError, search, setResults, setQuery };
}
