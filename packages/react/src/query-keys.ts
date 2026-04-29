import type { ApplicationStatus, DuesStatus, Member, MemberRole, Shift } from "@playaos/api-client";

export const keys = {
  all: ["@playaos"] as const,

  members: {
    all: () => ["@playaos", "members"] as const,
    list: (params?: { role?: MemberRole; status?: string }) => ["@playaos", "members", "list", params] as const,
    get: (id: string) => ["@playaos", "members", "get", id] as const,
  },

  applications: {
    all: () => ["@playaos", "applications"] as const,
    list: (params?: { status?: ApplicationStatus; year?: number }) =>
      ["@playaos", "applications", "list", params] as const,
  },

  dues: {
    all: () => ["@playaos", "dues"] as const,
    list: (params?: { userId?: string; year?: number }) => ["@playaos", "dues", "list", params] as const,
  },

  shifts: {
    all: () => ["@playaos", "shifts"] as const,
    list: (params?: { year?: number; fromDate?: string; toDate?: string; publishedOnly?: boolean }) =>
      ["@playaos", "shifts", "list", params] as const,
  },

  org: {
    all: () => ["@playaos", "org"] as const,
    get: () => ["@playaos", "org", "get"] as const,
  },
} as const;
