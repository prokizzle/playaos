"use client";

import { useAuth } from "@clerk/nextjs";
import { useQuery } from "@tanstack/react-query";

import type { AttendingFilter } from "./use-members-filters";

export interface MembersQueryParams {
  page: number;
  pageSize: number;
  role: string;
  status: string;
  attending: AttendingFilter;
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
  attendanceResponse: "attending" | "not_attending" | "undecided" | null;
  shelterWizardDone: boolean | null;
  shelterStatus: "set_up" | "pending" | "not_set_up" | null;
  invitedAt: string | null;
  createdAt: string | null;
}

interface MembersResponse {
  members: MemberRow[];
  total: number;
  limit: number;
  offset: number;
}

async function fetchMembers(
  params: MembersQueryParams,
  getToken: () => Promise<string | null>,
): Promise<MembersResponse> {
  const token = await getToken();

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
  if (params.attending && params.attending !== "all") {
    searchParams.set("attending", params.attending);
  }
  if (params.search) {
    searchParams.set("q", params.search);
  }

  const res = await fetch(`/api/admin/members?${searchParams.toString()}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch members: ${res.status}`);
  }
  const json = await res.json();
  return json;
}

export function useMembersQuery(params: MembersQueryParams) {
  const { getToken } = useAuth();

  return useQuery({
    queryKey: ["admin", "members", params],
    queryFn: () => fetchMembers(params, getToken),
    placeholderData: (prev) => prev,
  });
}
