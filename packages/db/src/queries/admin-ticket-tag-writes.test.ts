import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  lock: vi.fn(),
  where: vi.fn(),
  values: vi.fn(),
  conflict: vi.fn(),
  returning: vi.fn(),
  deleteWhere: vi.fn(),
}));
vi.mock("../client", () => ({
  dbAdmin: {
    transaction: (work: (tx: unknown) => unknown) =>
      work({
        select: () => ({
          from: () => ({
            where: (condition: unknown) => {
              mocks.where(condition);
              return { for: mocks.lock };
            },
          }),
        }),
        insert: () => ({
          values: (values: unknown) => {
            mocks.values(values);
            return {
              onConflictDoUpdate: (conflict: unknown) => {
                mocks.conflict(conflict);
                return { returning: mocks.returning };
              },
            };
          },
        }),
        delete: () => ({ where: mocks.deleteWhere }),
      }),
  },
}));

import { changeMemberTagAssignment, InvalidMemberError, InvalidMemberTagError } from "./member-tags";
import { upsertMemberTicketFields } from "./tickets";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.lock.mockResolvedValue([{ id: "member" }]);
  mocks.returning.mockResolvedValue([{ id: "camp-year", ticketConfirmationNumber: null }]);
});

function assertOrgScoped(condition: Parameters<PgDialect["sqlToQuery"]>[0], table: string) {
  const query = new PgDialect().sqlToQuery(condition);
  expect(query.sql).toContain(`"${table}"."org_id"`);
  expect(query.params).toContain("org");
}

describe("member/year ticket writes", () => {
  it("locks the org-owned member and only updates explicitly supplied fields", async () => {
    await upsertMemberTicketFields("member", 2027, "org", { ticketConfirmationNumber: null });
    assertOrgScoped(mocks.where.mock.calls[0][0], "profiles");
    expect(mocks.lock).toHaveBeenCalledWith("share");
    expect(mocks.values).toHaveBeenCalledWith({
      userId: "member",
      year: 2027,
      orgId: "org",
      ticketConfirmationNumber: null,
    });
    expect(mocks.conflict.mock.calls[0][0].set).toEqual({
      ticketConfirmationNumber: null,
      updatedAt: expect.any(String),
    });
  });
  it("cannot create a camp-year for a foreign member", async () => {
    mocks.lock.mockResolvedValue([]);
    await expect(upsertMemberTicketFields("foreign", 2027, "org", { vehiclePassStatus: null })).rejects.toBeInstanceOf(
      InvalidMemberError,
    );
    expect(mocks.values).not.toHaveBeenCalled();
  });
});

describe("single tag assignment writes", () => {
  const input = { memberId: "member", tagId: "tag", orgId: "org", assignedBy: "admin" };
  it("validates and locks both member and tag in the transaction", async () => {
    await changeMemberTagAssignment(input);
    assertOrgScoped(mocks.where.mock.calls[0][0], "profiles");
    assertOrgScoped(mocks.where.mock.calls[1][0], "member_tags");
    expect(mocks.values).toHaveBeenCalledWith({ userId: "member", tagId: "tag", orgId: "org", assignedBy: "admin" });
  });
  it("rejects a foreign member before modifying assignments", async () => {
    mocks.lock.mockResolvedValue([]);
    await expect(changeMemberTagAssignment(input)).rejects.toBeInstanceOf(InvalidMemberError);
    expect(mocks.values).not.toHaveBeenCalled();
  });
  it("rejects a foreign tag before modifying assignments", async () => {
    mocks.lock.mockResolvedValueOnce([{ id: "member" }]).mockResolvedValueOnce([]);
    await expect(changeMemberTagAssignment(input)).rejects.toBeInstanceOf(InvalidMemberTagError);
    expect(mocks.values).not.toHaveBeenCalled();
  });
  it("removes only the requested member/tag pair within its org", async () => {
    await changeMemberTagAssignment({ ...input, remove: true });
    const condition = mocks.deleteWhere.mock.calls[0][0];
    assertOrgScoped(condition, "member_tag_assignments");
    expect(new PgDialect().sqlToQuery(condition).params).toEqual(["org", "member", "tag"]);
    expect(mocks.values).not.toHaveBeenCalled();
  });
});
