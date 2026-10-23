"use client";

import { useQuery } from "@tanstack/react-query";

import { createClient } from "@/lib/supabase/client";

export type SyncStatusFilter = "all" | "synced" | "not_synced" | "failed" | "deleted";
export type ProfileStatusFilter = "all" | "active";

export interface ContactSyncQueryParams {
  page: number;
  pageSize: number;
  sortBy: string;
  sortOrder: "asc" | "desc";
  search: string;
  syncStatus: SyncStatusFilter;
  profileStatus: ProfileStatusFilter;
}

export interface ContactSyncRow {
  profileId: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string | null;
  birthday: string | null;
  profileStatus: string;
  syncStatus: "synced" | "failed" | "deleted" | null;
  syncedAt: string | null;
  googleResourceName: string | null;
  errorMessage: string | null;
}

interface ContactSyncResponse {
  data: ContactSyncRow[];
  total: number;
}

async function fetchContactSyncData(params: ContactSyncQueryParams): Promise<ContactSyncResponse> {
  const supabase = createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();

  const searchParams = new URLSearchParams();
  searchParams.set("limit", String(params.pageSize));
  searchParams.set("offset", String(params.page * params.pageSize));
  searchParams.set("sortBy", params.sortBy);
  searchParams.set("sortOrder", params.sortOrder);

  if (params.syncStatus && params.syncStatus !== "all") {
    searchParams.set("syncStatus", params.syncStatus);
  }
  if (params.profileStatus && params.profileStatus !== "all") {
    searchParams.set("profileStatus", params.profileStatus);
  }
  if (params.search) {
    searchParams.set("q", params.search);
  }

  const res = await fetch(`/api/admin/contacts?${searchParams.toString()}`, {
    headers: session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {},
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch contacts: ${res.status}`);
  }
  const json = await res.json();
  return json;
}

export function useContactSyncQuery(params: ContactSyncQueryParams) {
  return useQuery({
    queryKey: ["admin", "contacts", params],
    queryFn: () => fetchContactSyncData(params),
    placeholderData: (prev) => prev,
  });
}
