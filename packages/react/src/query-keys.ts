import type { ApplicationStatus, MemberRole } from "@playaos/api-client";

type MembersListParams = { role?: MemberRole; status?: string };
type ApplicationsListParams = { status?: ApplicationStatus; year?: number; eventId?: string };
type DuesListParams = { userId?: string; year?: number; eventId?: string };
type ShiftsListParams = {
  year?: number;
  eventId?: string;
  fromDate?: string;
  toDate?: string;
  publishedOnly?: boolean;
};

export function normalizeMembersParams(params?: MembersListParams): MembersListParams | undefined {
  if (!params) return undefined;

  return {
    ...(params.role !== undefined ? { role: params.role } : {}),
    ...(params.status !== undefined ? { status: params.status } : {}),
  };
}

export function normalizeApplicationsParams(params?: ApplicationsListParams): ApplicationsListParams | undefined {
  if (!params) return undefined;

  return {
    ...(params.status !== undefined ? { status: params.status } : {}),
    ...(params.year !== undefined ? { year: params.year } : {}),
    ...(params.eventId !== undefined ? { eventId: params.eventId } : {}),
  };
}

export function normalizeDuesParams(params?: DuesListParams): DuesListParams | undefined {
  if (!params) return undefined;

  return {
    ...(params.userId !== undefined ? { userId: params.userId } : {}),
    ...(params.year !== undefined ? { year: params.year } : {}),
    ...(params.eventId !== undefined ? { eventId: params.eventId } : {}),
  };
}

export function normalizeShiftsParams(params?: ShiftsListParams): ShiftsListParams | undefined {
  if (!params) return undefined;

  return {
    ...(params.year !== undefined ? { year: params.year } : {}),
    ...(params.eventId !== undefined ? { eventId: params.eventId } : {}),
    ...(params.fromDate !== undefined ? { fromDate: params.fromDate } : {}),
    ...(params.toDate !== undefined ? { toDate: params.toDate } : {}),
    ...(params.publishedOnly !== undefined ? { publishedOnly: params.publishedOnly } : {}),
  };
}

export const keys = {
  all: ["@playaos"] as const,

  members: {
    all: () => ["@playaos", "members"] as const,
    list: (params?: MembersListParams) => ["@playaos", "members", "list", normalizeMembersParams(params)] as const,
    get: (id: string) => ["@playaos", "members", "get", id] as const,
  },

  applications: {
    all: () => ["@playaos", "applications"] as const,
    list: (params?: ApplicationsListParams) =>
      ["@playaos", "applications", "list", normalizeApplicationsParams(params)] as const,
  },

  dues: {
    all: () => ["@playaos", "dues"] as const,
    list: (params?: DuesListParams) => ["@playaos", "dues", "list", normalizeDuesParams(params)] as const,
  },

  shifts: {
    all: () => ["@playaos", "shifts"] as const,
    list: (params?: ShiftsListParams) => ["@playaos", "shifts", "list", normalizeShiftsParams(params)] as const,
  },

  org: {
    all: () => ["@playaos", "org"] as const,
    get: () => ["@playaos", "org", "get"] as const,
  },

  commitments: {
    all: () => ["@playaos", "commitments"] as const,
    list: (eventId?: string) => ["@playaos", "commitments", "list", eventId ?? null] as const,
  },

  waivers: {
    all: () => ["@playaos", "waivers"] as const,
    active: (orgId: string, eventId?: string) => ["@playaos", "waivers", "active", orgId, eventId ?? null] as const,
  },
} as const;
