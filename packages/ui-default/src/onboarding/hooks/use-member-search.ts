"use client";

import type { MemberSearchResult } from "../shelter-wizard.types";
import { useDebouncedSearch } from "./use-debounced-search";

export function useMemberSearch(searchFn: (query: string) => Promise<MemberSearchResult[]>) {
  return useDebouncedSearch(searchFn);
}
