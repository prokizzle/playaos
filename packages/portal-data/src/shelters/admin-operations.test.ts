import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  transaction: vi.fn(),
  select: vi.fn(),
  assignment: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  insert: vi.fn(),
  addon: vi.fn(),
}));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { transaction: m.transaction } }));
vi.mock("./owner", () => ({
  OwnerShelterError: class extends Error {
    constructor(
      readonly code: string,
      message: string,
    ) {
      super(message);
    }
  },
  createOwnedShelter: vi.fn(),
  updateOwnedShelter: vi.fn(),
  deleteOwnedShelter: vi.fn(),
  assignShelterAddon: m.addon,
}));
const { applyAdminShelterOperation } = await import("./admin-operations");
const shelter = {
  id: "shelter",
  orgId: "org",
  year: 2027,
  ownerUserId: "old",
  rvDuesPayerUserId: null,
  shelterType: "rv",
  rvAmperage: 30,
  maxOccupants: 3,
};
function query(rows: unknown[]) {
  const c = {
    from: vi.fn(),
    where: vi.fn(),
    orderBy: vi.fn(),
    for: vi.fn(),
    limit: vi.fn().mockResolvedValue(rows),
    // biome-ignore lint/suspicious/noThenProperty: Drizzle is thenable
    then: (resolve: (value: unknown) => void) => resolve(rows),
  };
  for (const fn of [c.from, c.where, c.orderBy, c.for]) fn.mockReturnValue(c);
  return c;
}
let writes: ReturnType<typeof vi.fn>;
let deletes: ReturnType<typeof vi.fn>;
beforeEach(() => {
  vi.resetAllMocks();
  m.transaction.mockImplementation((callback) =>
    callback({
      select: m.select,
      update: m.update,
      delete: m.remove,
      insert: m.insert,
      query: { shelterAssignments: { findFirst: m.assignment } },
    }),
  );
  writes = vi.fn().mockReturnValue({ where: vi.fn().mockResolvedValue(undefined) });
  deletes = vi.fn().mockResolvedValue(undefined);
  m.update.mockReturnValue({ set: writes });
  m.remove.mockReturnValue({ where: deletes });
  m.insert.mockReturnValue({ values: vi.fn().mockResolvedValue(undefined) });
});
it("rejects a target profile outside the tenant before writes", async () => {
  const q = query([]);
  m.select.mockReturnValue(q);
  await expect(
    applyAdminShelterOperation("org", { action: "assign", shelterId: "shelter", userId: "outsider" }),
  ).rejects.toMatchObject({ code: "not_found" });
  expect(new PgDialect().sqlToQuery(q.where.mock.calls[0][0]).params).toEqual(
    expect.arrayContaining(["org", "outsider"]),
  );
  expect(m.insert).not.toHaveBeenCalled();
});
it("rejects capacity overflow before inserting an assignment", async () => {
  m.select
    .mockReturnValueOnce(query([{ id: "member" }]))
    .mockReturnValueOnce(query([shelter]))
    .mockReturnValueOnce(query([]))
    .mockReturnValueOnce(query([{ count: 3 }]));
  await expect(
    applyAdminShelterOperation("org", { action: "assign", shelterId: "shelter", userId: "member" }),
  ).rejects.toMatchObject({ code: "conflict" });
  expect(m.insert).not.toHaveBeenCalled();
});
it("requires owner transfer before assignment removal", async () => {
  m.assignment.mockResolvedValue({ id: "assignment", shelterId: "shelter", isOwner: true, status: "confirmed" });
  m.select.mockReturnValue(query([shelter]));
  await expect(
    applyAdminShelterOperation("org", { action: "remove", assignmentId: "assignment" }),
  ).rejects.toMatchObject({ code: "validation" });
  expect(m.remove).not.toHaveBeenCalled();
});
it("preserves explicit third party payer during ownership transfer", async () => {
  m.select
    .mockReturnValueOnce(query([{ id: "new" }]))
    .mockReturnValueOnce(query([{ ...shelter, rvDuesPayerUserId: "payer" }]));
  m.assignment.mockResolvedValue({ id: "assignment", status: "confirmed" });
  await applyAdminShelterOperation("org", { action: "transfer", shelterId: "shelter", newOwnerUserId: "new" });
  expect(m.addon).not.toHaveBeenCalled();
  expect(m.remove).not.toHaveBeenCalled();
  expect(writes).toHaveBeenCalledWith({ ownerUserId: "new" });
});
it("moves owner-paid RV fees using the shelter year", async () => {
  m.select.mockReturnValueOnce(query([{ id: "new" }])).mockReturnValueOnce(query([shelter]));
  m.assignment.mockResolvedValue({ id: "assignment", status: "confirmed" });
  await applyAdminShelterOperation("org", { action: "transfer", shelterId: "shelter", newOwnerUserId: "new" });
  expect(m.addon).toHaveBeenCalledWith(expect.anything(), { orgId: "org", userId: "new" }, "rv", 30, 2027);
  expect(new PgDialect().sqlToQuery(deletes.mock.calls[0][0]).params).toEqual(
    expect.arrayContaining(["org", "old", 2027, "addon"]),
  );
});
it("requires coordinates to be paired", async () => {
  m.select.mockReturnValue(query([shelter]));
  await expect(
    applyAdminShelterOperation("org", { action: "placement", shelterId: "shelter", mapX: 12, mapY: null }),
  ).rejects.toMatchObject({ code: "validation" });
  expect(m.update).not.toHaveBeenCalled();
});
