import { beforeEach, describe, expect, it, vi } from "vitest";

const mockFindMany = vi.fn();
const mockUpdateReturning = vi.fn();
const mockUpdateWhere = vi.fn((..._args: unknown[]) => ({
  returning: (...args: unknown[]) => mockUpdateReturning(...args),
}));
const mockUpdateSet = vi.fn((..._args: unknown[]) => ({ where: (...args: unknown[]) => mockUpdateWhere(...args) }));
const mockUpdate = vi.fn((..._args: unknown[]) => ({ set: (...args: unknown[]) => mockUpdateSet(...args) }));

vi.mock("../client", () => ({
  dbAdmin: {
    query: {
      profiles: {
        findMany: (...args: unknown[]) => mockFindMany(...args),
      },
    },
    update: (...args: unknown[]) => mockUpdate(...args),
  },
}));

import { bulkInviteByEmail, listAccounts } from "./accounts";

describe("listAccounts", () => {
  beforeEach(() => {
    mockFindMany.mockReset();
  });

  it("returns org accounts via findMany with limit/offset", async () => {
    mockFindMany.mockResolvedValue([{ id: "p1", email: "a@b.co" }]);
    const rows = await listAccounts("org-1", { limit: 25, offset: 5 });
    expect(rows).toEqual([{ id: "p1", email: "a@b.co" }]);
    const call = mockFindMany.mock.calls[0][0];
    expect(call.limit).toBe(25);
    expect(call.offset).toBe(5);
  });
});

describe("bulkInviteByEmail", () => {
  beforeEach(() => {
    mockFindMany.mockReset();
    mockUpdate.mockClear();
    mockUpdateSet.mockClear();
    mockUpdateWhere.mockClear();
    mockUpdateReturning.mockReset();
    // Default: the UPDATE invites exactly the rows it matched.
    mockUpdateReturning.mockResolvedValue([]);
  });

  it("marks uninvited invitable profiles invited and maps per-email results", async () => {
    mockFindMany.mockResolvedValue([
      { id: "p1", email: "new@example.com", status: "active", invitedAt: null },
      { id: "p2", email: "already@example.com", status: "active", invitedAt: "2026-01-01T00:00:00.000Z" },
    ]);
    mockUpdateReturning.mockResolvedValue([{ id: "p1" }]);

    const results = await bulkInviteByEmail("org-1", ["new@example.com", "already@example.com", "missing@example.com"]);

    expect(mockUpdate).toHaveBeenCalledTimes(1);
    expect(results).toEqual([
      { email: "new@example.com", status: "invited" },
      { email: "already@example.com", status: "already_member" },
      { email: "missing@example.com", status: "error", error: "No member found for this email in the camp" },
    ]);
  });

  it("does not run an update when every match is already invited", async () => {
    mockFindMany.mockResolvedValue([
      { id: "p2", email: "already@example.com", status: "active", invitedAt: "2026-01-01T00:00:00.000Z" },
    ]);
    const results = await bulkInviteByEmail("org-1", ["already@example.com"]);
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(results).toEqual([{ email: "already@example.com", status: "already_member" }]);
  });

  it("reports a non-invitable status profile as not_invitable and skips it in the update", async () => {
    mockFindMany.mockResolvedValue([
      { id: "p1", email: "pending@example.com", status: "pending", invitedAt: null },
      { id: "p2", email: "active@example.com", status: "active", invitedAt: null },
    ]);
    mockUpdateReturning.mockResolvedValue([{ id: "p2" }]);

    const results = await bulkInviteByEmail("org-1", ["pending@example.com", "active@example.com"]);

    // Only the invitable id is passed to the update's inArray filter.
    expect(mockUpdate).toHaveBeenCalledTimes(1);
    expect(results).toEqual([
      { email: "pending@example.com", status: "not_invitable" },
      { email: "active@example.com", status: "invited" },
    ]);
  });

  it("reports already_member when a concurrent invite wins the race (UPDATE no-ops the row)", async () => {
    // Snapshot shows the profile invitable + uninvited, but the UPDATE returns no
    // rows because a concurrent request stamped invitedAt first.
    mockFindMany.mockResolvedValue([{ id: "p1", email: "racy@example.com", status: "active", invitedAt: null }]);
    mockUpdateReturning.mockResolvedValue([]);

    const results = await bulkInviteByEmail("org-1", ["racy@example.com"]);

    expect(mockUpdate).toHaveBeenCalledTimes(1);
    expect(results).toEqual([{ email: "racy@example.com", status: "already_member" }]);
  });

  it("normalizes + dedupes emails before querying", async () => {
    mockFindMany.mockResolvedValue([{ id: "p1", email: "new@example.com", status: "active", invitedAt: null }]);
    mockUpdateReturning.mockResolvedValue([{ id: "p1" }]);
    const results = await bulkInviteByEmail("org-1", ["New@Example.com", "new@example.com", " "]);
    // Deduped to a single normalized email → one result.
    expect(results).toEqual([{ email: "new@example.com", status: "invited" }]);
  });

  it("returns an empty array for no usable emails", async () => {
    const results = await bulkInviteByEmail("org-1", ["", "   "]);
    expect(results).toEqual([]);
    expect(mockFindMany).not.toHaveBeenCalled();
  });
});
