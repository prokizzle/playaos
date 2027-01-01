import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockFindFirst, mockWhere, mockLimit } = vi.hoisted(() => ({
  mockFindFirst: vi.fn(),
  mockWhere: vi.fn(),
  mockLimit: vi.fn(),
}));
vi.mock("../client", () => ({
  dbAdmin: {
    query: { oauthClients: { findFirst: mockFindFirst } },
    select: () => ({ from: () => ({ innerJoin: () => ({ where: mockWhere }) }) }),
  },
}));

import { getOAuthClientOrgName, isOAuthClientBoundToOrg } from "./oauth-clients";

/** Render the `where` handed to findFirst, so the filter itself is under test. */
function renderedWhere(): { sql: string; params: unknown[] } {
  const [args] = mockFindFirst.mock.calls[0] ?? [];
  if (!args) throw new Error("findFirst was not called");
  return new PgDialect().sqlToQuery((args as { where: SQL }).where);
}

describe("isOAuthClientBoundToOrg", () => {
  beforeEach(() => mockFindFirst.mockReset());

  it("is true when a live client row matches in the org", async () => {
    mockFindFirst.mockResolvedValue({ id: "row-1" });
    await expect(isOAuthClientBoundToOrg("client-1", "org-1")).resolves.toBe(true);
  });

  it("is false when no row matches", async () => {
    mockFindFirst.mockResolvedValue(undefined);
    await expect(isOAuthClientBoundToOrg("client-1", "org-1")).resolves.toBe(false);
  });

  it("matches client_id or supabase_client_id, scoped to the org, excluding revoked rows", async () => {
    mockFindFirst.mockResolvedValue(undefined);
    await isOAuthClientBoundToOrg("client-1", "org-1");

    const { sql, params } = renderedWhere();
    expect(sql).toContain('"oauth_clients"."client_id" = $1');
    expect(sql).toContain('"oauth_clients"."supabase_client_id" = $2');
    expect(sql).toMatch(/\) and "oauth_clients"\."org_id" = \$3 and "oauth_clients"\."revoked_at" is null/);
    expect(params).toEqual(["client-1", "client-1", "org-1"]);
  });
});

describe("getOAuthClientOrgName", () => {
  beforeEach(() => {
    mockWhere.mockReset().mockReturnValue({ limit: mockLimit });
    mockLimit.mockReset();
  });

  it("returns the name of the camp the client is registered to", async () => {
    mockLimit.mockResolvedValue([{ name: "Example Camp" }]);
    await expect(getOAuthClientOrgName("sb-1")).resolves.toBe("Example Camp");
  });

  it("returns null when the client has no live camp registration", async () => {
    mockLimit.mockResolvedValue([]);
    await expect(getOAuthClientOrgName("sb-1")).resolves.toBeNull();
  });

  it("matches the Supabase client id only and excludes revoked rows", async () => {
    mockLimit.mockResolvedValue([]);
    await getOAuthClientOrgName("sb-1");

    const { sql, params } = new PgDialect().sqlToQuery(mockWhere.mock.calls[0]?.[0] as SQL);
    expect(sql).toBe('("oauth_clients"."supabase_client_id" = $1 and "oauth_clients"."revoked_at" is null)');
    expect(params).toEqual(["sb-1"]);
  });
});
