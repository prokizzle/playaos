// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  mockSelect: vi.fn(),
  mockFrom: vi.fn(),
  mockInnerJoin: vi.fn(),
  mockWhere: vi.fn(),
  mockOrderBy: vi.fn(),
}));

vi.mock("@playa-os/db", () => ({
  dbAdmin: {
    select: mocks.mockSelect,
  },
  organizations: { id: "orgId", name: "orgName", slug: "orgSlug" },
  profiles: { orgId: "profileOrgId", role: "profileRole", supabaseUserId: "supabaseUserId" },
}));

vi.mock("drizzle-orm", () => ({
  asc: (value: unknown) => ({ _asc: value }),
  eq: (a: unknown, b: unknown) => ({ _eq: [a, b] }),
}));

import { resolveDirectLoginDestination } from "./post-auth-destination";

function mockRows(rows: Array<{ orgId: string; name: string; slug: string; role: string | null }>) {
  mocks.mockOrderBy.mockResolvedValue(rows);
}

describe("resolveDirectLoginDestination", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.mockSelect.mockReturnValue({ from: mocks.mockFrom });
    mocks.mockFrom.mockReturnValue({ innerJoin: mocks.mockInnerJoin });
    mocks.mockInnerJoin.mockReturnValue({ where: mocks.mockWhere });
    mocks.mockWhere.mockReturnValue({ orderBy: mocks.mockOrderBy });
  });

  it("sends platform-capable users to the platform", async () => {
    mockRows([
      { orgId: "org-1", name: "Camp One", slug: "camp-one", role: "member" },
      { orgId: "org-2", name: "Camp Two", slug: "camp-two", role: "admin" },
    ]);

    await expect(resolveDirectLoginDestination("user-1")).resolves.toEqual({ type: "platform" });
  });

  it("sends member-only users with one camp directly to that camp", async () => {
    mockRows([{ orgId: "org-1", name: "Camp One", slug: "camp-one", role: "member" }]);

    await expect(resolveDirectLoginDestination("user-1")).resolves.toEqual({
      type: "camp",
      camp: { orgId: "org-1", name: "Camp One", slug: "camp-one" },
    });
  });

  it("sends member-only users with multiple camps to the chooser", async () => {
    mockRows([
      { orgId: "org-1", name: "Camp One", slug: "camp-one", role: "member" },
      { orgId: "org-2", name: "Camp Two", slug: "camp-two", role: "member" },
    ]);

    await expect(resolveDirectLoginDestination("user-1")).resolves.toEqual({
      type: "chooser",
      camps: [
        { orgId: "org-1", name: "Camp One", slug: "camp-one" },
        { orgId: "org-2", name: "Camp Two", slug: "camp-two" },
      ],
    });
  });
});
