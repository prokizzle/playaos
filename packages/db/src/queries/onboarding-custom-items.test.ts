import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ category: vi.fn(), values: vi.fn(), returning: vi.fn(), where: vi.fn() }));
vi.mock("../client", () => ({
  dbAdmin: {
    query: { checklistCategories: { findFirst: mocks.category } },
    insert: () => ({ values: mocks.values }),
    update: () => ({ set: () => ({ where: mocks.where }) }),
    delete: () => ({ where: mocks.where }),
  },
}));

import {
  createMemberCustomChecklistItem,
  deleteMemberCustomChecklistItem,
  updateMemberCustomChecklistItem,
} from "./onboarding";

const input = { orgId: "camp-1", userId: "member-1", categoryId: "category-1", name: "Socks", year: 2027 };
const dialect = new PgDialect();
beforeEach(() => {
  vi.resetAllMocks();
  mocks.category.mockResolvedValue({ id: input.categoryId });
  mocks.returning.mockResolvedValue([{ id: "item-1", ...input, completed: false }]);
  mocks.values.mockReturnValue({ returning: mocks.returning });
  mocks.where.mockReturnValue({ returning: mocks.returning });
});

describe("personal checklist writes", () => {
  it("validates category against tenant and persists explicit year", async () => {
    await createMemberCustomChecklistItem(input);
    const sql = dialect.sqlToQuery(mocks.category.mock.calls[0][0].where as SQL);
    expect(sql.params).toEqual([input.categoryId, input.orgId]);
    expect(mocks.values).toHaveBeenCalledWith({ ...input, eventId: null, completed: false });
  });
  it("persists an event-scoped item without an annual year", async () => {
    const eventId = "event-1";
    const eventInput = { orgId: input.orgId, userId: input.userId, categoryId: input.categoryId, name: input.name };
    await createMemberCustomChecklistItem({ ...eventInput, eventId });
    expect(mocks.values).toHaveBeenCalledWith({ ...eventInput, eventId, year: null, completed: false });
  });
  it("does not insert when category belongs to another tenant", async () => {
    mocks.category.mockResolvedValue(undefined);
    expect(await createMemberCustomChecklistItem(input)).toBeNull();
    expect(mocks.values).not.toHaveBeenCalled();
  });
  it.each(["update", "delete"])("%s scopes to item, camp and acting member", async (method) => {
    const owner = { orgId: input.orgId, userId: input.userId, itemId: "item-1" };
    if (method === "update") await updateMemberCustomChecklistItem({ ...owner, completed: true });
    else await deleteMemberCustomChecklistItem(owner);
    const sql = dialect.sqlToQuery(mocks.where.mock.calls[0][0] as SQL);
    expect(sql.params).toEqual([owner.itemId, owner.orgId, owner.userId]);
    expect(sql.sql).toContain('"org_id"');
    expect(sql.sql).toContain('"user_id"');
  });
  it("returns null for unmatched update and delete", async () => {
    mocks.returning.mockResolvedValue([]);
    const owner = { orgId: input.orgId, userId: input.userId, itemId: "missing" };
    expect(await updateMemberCustomChecklistItem({ ...owner, completed: true })).toBeNull();
    expect(await deleteMemberCustomChecklistItem(owner)).toBeNull();
  });
});
