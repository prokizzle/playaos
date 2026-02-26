"use client";

import { useQuery } from "@tanstack/react-query";

import { createClient } from "@/lib/supabase/client";

export interface MembersQueryParams {
  page: number;
  pageSize: number;
  role: string;
  status: string;
  search: string;
  sortBy: string;
  sortOrder: "asc" | "desc";
}

export interface MemberRow {
  id: string;
  name: string | null;
  firstName: string | null;
  lastName: string | null;
  email: string;
  phone: string | null;
  role: string | null;
  status: string | null;
  adminRoles: string[] | null;
  isAttendingThisYear: boolean | null;
  invitedAt: string | null;
  createdAt: string | null;
}

interface MembersResponse {
  members: MemberRow[];
  total: number;
  limit: number;
  offset: number;
}

async function fetchMembers(params: MembersQueryParams): Promise<MembersResponse> {
  const supabase = createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();

  const searchParams = new URLSearchParams();
  searchParams.set("limit", String(params.pageSize));
  searchParams.set("offset", String(params.page * params.pageSize));
  searchParams.set("sortBy", params.sortBy);
  searchParams.set("sortOrder", params.sortOrder);

  if (params.role && params.role !== "all") {
    searchParams.set("role", params.role);
  }
  if (params.status && params.status !== "all") {
    searchParams.set("status", params.status);
  }
  if (params.search) {
    searchParams.set("q", params.search);
  }

  const res = await fetch(`/api/admin/members?${searchParams.toString()}`, {
    headers: session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {},
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch members: ${res.status}`);
  }
  const json = await res.json();
  return json;
}

export function useMembersQuery(params: MembersQueryParams) {
  return useQuery({
    queryKey: ["admin", "members", params],
    queryFn: () => fetchMembers(params),
    placeholderData: (prev) => prev,
  });
}
