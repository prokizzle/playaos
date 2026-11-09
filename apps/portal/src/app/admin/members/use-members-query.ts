"use client";

import { useQuery } from "@tanstack/react-query";

import type { AttendingFilter } from "./use-members-filters";

export interface MembersQueryParams {
  /** The scope token the page rendered (`eventScopeToken`); null when the scope cannot render. */
  scopeToken: string | null;
  page: number;
  pageSize: number;
  /** Opaque keyset cursor (PLA-347). When set with created_at sort, replaces offset. */
  cursor?: string | null;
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
  nextCursor: string | null;
  hasMore: boolean;
}

async function fetchMembers(params: MembersQueryParams): Promise<MembersResponse> {
  const searchParams = new URLSearchParams();
  // The rendered scope, re-authorized by the route; never the event cookie another tab may change.
  if (params.scopeToken) searchParams.set("scope", params.scopeToken);
  searchParams.set("limit", String(params.pageSize));
  searchParams.set("sortBy", params.sortBy);
  searchParams.set("sortOrder", params.sortOrder);
  // Prefer keyset cursor for created_at (default); fall back to offset for other sorts.
  if (params.sortBy === "created_at" && params.cursor) {
    searchParams.set("cursor", params.cursor);
  } else if (params.sortBy !== "created_at") {
    searchParams.set("offset", String(params.page * params.pageSize));
  } else if (params.page > 0 && params.cursor) {
    searchParams.set("cursor", params.cursor);
  }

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

  const res = await fetch(`/api/admin/members?${searchParams.toString()}`);
  if (!res.ok) {
    const bodyText = await res.text().catch(() => "");
    let errorMessage = bodyText.trim();
    try {
      const body = JSON.parse(bodyText) as { error?: unknown; message?: unknown };
      const routeMessage = typeof body.error === "string" ? body.error : body.message;
      if (typeof routeMessage === "string" && routeMessage) {
        errorMessage = routeMessage;
      }
    } catch {
      // Non-JSON error bodies still include their raw text when available.
    }
    throw new Error(
      errorMessage
        ? `Failed to fetch members: ${res.status} ${errorMessage}`
        : `Failed to fetch members: ${res.status}`,
    );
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
