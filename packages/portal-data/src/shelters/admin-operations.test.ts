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
  eligible: vi.fn(),
  lockOrg: vi.fn(),
  assertWritable: vi.fn(),
}));
vi.mock("./event-eligibility", () => ({ hasEventShelterEligibility: m.eligible }));
vi.mock("../participation/org-lock", () => ({ lockOrgKeyShare: m.lockOrg }));
vi.mock("../org/event-writable", () => ({ assertEventWritable: m.assertWritable }));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { transaction: m.transaction } }));
vi.mock("./owner", async () => ({
  addonFeeWhere: (await vi.importActual<typeof import("./owner")>("./owner")).addonFeeWhere,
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
const { EventReadOnlyError } = await import("@playa-os/portal-infra/errors/errors");
const shelter = {
  id: "shelter",
  orgId: "org",
  year: 2027,
  eventId: null,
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
  expect(m.addon).toHaveBeenCalledWith(expect.anything(), { orgId: "org", userId: "new" }, "rv", 30, {
    year: 2027,
    eventId: null,
  });
  const removed = new PgDialect().sqlToQuery(deletes.mock.calls[0][0]);
  expect(removed.params).toEqual(expect.arrayContaining(["org", "old", 2027, "addon"]));
  expect(removed.sql).toContain('"event_id" is null');
});
it("locks the new owner's profile FOR NO KEY UPDATE, so a fee INSERT's FK check is not blocked", async () => {
  const member = query([{ id: "new" }]);
  m.select.mockReturnValueOnce(member).mockReturnValueOnce(query([shelter]));
  m.assignment.mockResolvedValue({ id: "assignment", status: "confirmed" });
  await applyAdminShelterOperation("org", { action: "transfer", shelterId: "shelter", newOwnerUserId: "new" });
  expect(member.for).toHaveBeenCalledWith("no key update");
});
it("keeps the old owner's fee and the payer when an RV with no amperage changes owner", async () => {
  m.select
    .mockReturnValueOnce(query([{ id: "new" }]))
    .mockReturnValueOnce(query([{ ...shelter, rvAmperage: null, rvDuesPayerUserId: "old" }]));
  m.assignment.mockResolvedValue({ id: "assignment", status: "confirmed" });
  await applyAdminShelterOperation("org", { action: "transfer", shelterId: "shelter", newOwnerUserId: "new" });
  expect(m.remove).not.toHaveBeenCalled();
  expect(m.addon).not.toHaveBeenCalled();
  expect(writes).toHaveBeenCalledWith({ ownerUserId: "new" });
});
it("refuses to hand an event shelter to a non-participant", async () => {
  m.eligible.mockResolvedValue(false);
  m.select.mockReturnValueOnce(query([{ id: "new" }])).mockReturnValueOnce(query([{ ...shelter, eventId: "event-a" }]));
  m.assignment.mockResolvedValue({ id: "assignment", status: "confirmed" });
  await expect(
    applyAdminShelterOperation(
      "org",
      { action: "transfer", shelterId: "shelter", newOwnerUserId: "new" },
      { eventId: "event-a", year: 2027 },
    ),
  ).rejects.toMatchObject({ code: "validation" });
  expect(m.eligible).toHaveBeenCalledWith(expect.anything(), { orgId: "org", eventId: "event-a", profileId: "new" });
  expect(m.update).not.toHaveBeenCalled();
});
it("moves an event shelter's RV fee by event, never by year", async () => {
  m.eligible.mockResolvedValue(true);
  const eventShelter = { ...shelter, year: null, eventId: "event-a" };
  m.select.mockReturnValueOnce(query([{ id: "new" }])).mockReturnValueOnce(query([eventShelter]));
  m.assignment.mockResolvedValue({ id: "assignment", status: "confirmed" });
  await applyAdminShelterOperation(
    "org",
    { action: "transfer", shelterId: "shelter", newOwnerUserId: "new" },
    { eventId: "event-a", year: 2027 },
  );
  expect(m.addon).toHaveBeenCalledWith(expect.anything(), { orgId: "org", userId: "new" }, "rv", 30, {
    year: null,
    eventId: "event-a",
  });
  const removed = new PgDialect().sqlToQuery(deletes.mock.calls[0][0]);
  expect(removed.params).toEqual(expect.arrayContaining(["org", "old", "addon", "event-a"]));
  expect(removed.params).not.toContain(2027);
});
it("refuses to approve an ineligible member into an event shelter, but allows a decline", async () => {
  m.eligible.mockResolvedValue(false);
  const eventShelter = { ...shelter, year: null, eventId: "event-a" };
  const invite = { id: "assignment", shelterId: "shelter", userId: "member", status: "invited", isOwner: false };
  m.assignment.mockResolvedValue(invite);
  m.select.mockReturnValue(query([eventShelter]));
  await expect(
    applyAdminShelterOperation("org", { action: "approve", assignmentId: "assignment" }, { eventId: "event-a" }),
  ).rejects.toMatchObject({ code: "validation" });
  expect(m.eligible).toHaveBeenCalledWith(expect.anything(), { orgId: "org", eventId: "event-a", profileId: "member" });
  expect(m.update).not.toHaveBeenCalled();

  await applyAdminShelterOperation(
    "org",
    { action: "status", assignmentId: "assignment", status: "declined" },
    { eventId: "event-a" },
  );
  expect(writes).toHaveBeenCalledWith({ status: "declined" });
});
it("404s an annual shelter outside the requested year", async () => {
  m.select.mockReturnValueOnce(query([{ id: "member" }])).mockReturnValueOnce(query([shelter]));
  await expect(
    applyAdminShelterOperation("org", { action: "assign", shelterId: "shelter", userId: "member" }, { year: 2028 }),
  ).rejects.toMatchObject({ code: "not_found" });
});
it("requires coordinates to be paired", async () => {
  m.select.mockReturnValue(query([shelter]));
  await expect(
    applyAdminShelterOperation("org", { action: "placement", shelterId: "shelter", mapX: 12, mapY: null }),
  ).rejects.toMatchObject({ code: "validation" });
  expect(m.update).not.toHaveBeenCalled();
});

// ADR-132, playa-0i3qp.11.2.33 PR3: the org, the member, the shelters, then the event, before any
// write or eligibility query (event-row-lock-order.md).
it("locks the org, the member and the shelters, then checks the event, before writing", async () => {
  const memberLock = query([{ id: "member" }]);
  const shelterLock = query([{ ...shelter, eventId: "event-1" }]);
  m.select.mockReturnValueOnce(memberLock).mockReturnValueOnce(shelterLock).mockReturnValue(query([]));
  m.eligible.mockResolvedValue(true);

  await applyAdminShelterOperation(
    "org",
    { action: "assign", shelterId: "shelter", userId: "member", forceOverCapacity: true },
    { eventId: "event-1" },
  );

  expect(m.assertWritable).toHaveBeenCalledWith(expect.anything(), "org", "event-1");
  const org = m.lockOrg.mock.invocationCallOrder[0] ?? Infinity;
  const member = memberLock.for.mock.invocationCallOrder[0] ?? Infinity;
  const shelters = shelterLock.for.mock.invocationCallOrder[0] ?? Infinity;
  const event = m.assertWritable.mock.invocationCallOrder[0] ?? Infinity;
  const eligibility = m.eligible.mock.invocationCallOrder[0] ?? -Infinity;
  const insert = m.insert.mock.invocationCallOrder[0] ?? -Infinity;
  expect(org).toBeLessThan(member);
  expect(member).toBeLessThan(shelters);
  expect(shelters).toBeLessThan(event);
  expect(event).toBeLessThan(eligibility);
  expect(event).toBeLessThan(insert);
});

it("refuses an archived event's shelter before any write or eligibility query", async () => {
  m.select.mockReturnValueOnce(query([{ ...shelter, eventId: "event-1" }]));
  m.assertWritable.mockRejectedValueOnce(new EventReadOnlyError("event-1"));

  await expect(
    applyAdminShelterOperation(
      "org",
      { action: "placement", shelterId: "shelter", mapX: 1, mapY: 1 },
      {
        eventId: "event-1",
      },
    ),
  ).rejects.toBeInstanceOf(EventReadOnlyError);
  expect(m.update).not.toHaveBeenCalled();
  expect(m.insert).not.toHaveBeenCalled();
  expect(m.remove).not.toHaveBeenCalled();
  expect(m.eligible).not.toHaveBeenCalled();
});
