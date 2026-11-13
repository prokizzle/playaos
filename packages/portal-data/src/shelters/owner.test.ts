import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  select: vi.fn(),
  insert: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  transaction: vi.fn(),
  existing: vi.fn(),
  tier: vi.fn(),
  notify: vi.fn(),
  share: vi.fn(),
  log: vi.fn(),
  eligibleIds: vi.fn(),
  event: vi.fn(),
  assertWritable: vi.fn(),
  writeParticipation: vi.fn(),
}));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { transaction: mocks.transaction } }));
vi.mock("../notifications/logistics", () => ({ notifyAdminsOfMemberChange: mocks.notify }));
vi.mock("./share-listing", () => ({ createShelterShareListing: mocks.share }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: mocks.log }));
vi.mock("./event-eligibility", () => ({ eligibleEventShelterProfileIds: mocks.eligibleIds }));
vi.mock("../org/event-writable", () => ({ assertEventWritable: mocks.assertWritable }));
vi.mock("../participation/write", () => ({ writeParticipation: mocks.writeParticipation }));
const lockOrg = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock("../participation/org-lock", () => ({ lockOrgKeyShare: lockOrg }));
const profileLocks = vi.hoisted(() => ({
  lockShelterProfiles: vi.fn(async (_tx: unknown, _orgId: string, ids: readonly string[]) => new Set(ids)),
  shelterRvPayer: vi.fn(async (): Promise<string | null> => null),
  payerRequestRequesterIds: vi.fn(async () => ["joiner", "declined", "invitee"]),
}));
vi.mock("./profile-lock", () => profileLocks);
const { createOwnedShelter, updateOwnedShelter, deleteOwnedShelter } = await import("./owner");
const actor = { orgId: "org-a", userId: "self", supabaseUserId: "auth-self", hideDrafts: false };
const tx = {
  select: mocks.select,
  insert: mocks.insert,
  update: mocks.update,
  delete: mocks.remove,
  query: {
    shelters: { findFirst: mocks.existing },
    feeTiers: { findFirst: mocks.tier },
    events: { findFirst: mocks.event },
  },
};
function query(rows: unknown[]) {
  const chain = {
    from: vi.fn(),
    where: vi.fn(),
    for: vi.fn(),
    limit: vi.fn().mockResolvedValue(rows),
    // biome-ignore lint/suspicious/noThenProperty: Drizzle select is thenable
    then: (resolve: (value: unknown) => void) => resolve(rows),
  };
  chain.from.mockReturnValue(chain);
  chain.where.mockReturnValue(chain);
  chain.for.mockReturnValue(chain);
  return chain;
}
let values: ReturnType<typeof vi.fn>;
beforeEach(() => {
  vi.clearAllMocks();
  mocks.select.mockReset().mockReturnValue(query([{ id: "self", name: "Camper" }]));
  mocks.transaction.mockImplementation((callback) => callback(tx));
  mocks.existing.mockResolvedValue(undefined);
  mocks.tier.mockResolvedValue({ id: "tier" });
  mocks.event.mockReset().mockResolvedValue({ name: "Burn 2026" });
  values = vi.fn().mockReturnValue({
    returning: vi.fn().mockResolvedValue([{ id: "shelter" }]),
    onConflictDoUpdate: vi.fn().mockResolvedValue(undefined),
  });
  mocks.insert.mockReturnValue({ values });
  mocks.update.mockReturnValue({ set: vi.fn().mockReturnValue({ where: vi.fn().mockResolvedValue(undefined) }) });
  mocks.remove.mockReturnValue({ where: vi.fn().mockResolvedValue(undefined) });
  mocks.share.mockResolvedValue("https://camp-list.example.com/housing/listing");
  mocks.assertWritable.mockReset().mockResolvedValue(undefined);
  mocks.writeParticipation.mockReset().mockResolvedValue({ event: { status: "written" } });
});
describe("shelter owner writes", () => {
  it("creates shelter, owner assignment and wizard completion together for the given year", async () => {
    const result = await createOwnedShelter(actor, {
      year: 2027,
      shelterType: "tent",
      name: "Tent",
      maxOccupants: 2,
      completeWizard: true,
    });
    expect(result).toEqual({ shelterId: "shelter", shareUrl: null });
    expect(mocks.transaction).toHaveBeenCalledOnce();
    expect(values).toHaveBeenCalledWith(expect.objectContaining({ orgId: "org-a", ownerUserId: "self", year: 2027 }));
    expect(values).toHaveBeenCalledWith([
      expect.objectContaining({ userId: "self", isOwner: true, status: "confirmed" }),
    ]);
    // A legacy shelter marks the wizard in the create's own transaction, through the shared writer.
    expect(mocks.writeParticipation).toHaveBeenCalledWith(
      tx,
      { orgId: "org-a", profileId: "self", scope: { year: 2027 } },
      { shelterWizardDone: true },
      { create: false },
    );
    const params = new PgDialect().sqlToQuery(mocks.existing.mock.calls[0][0].where).params;
    expect(params).toEqual(expect.arrayContaining(["org-a", "self", 2027]));
  });
  it("refuses an annual create without a year instead of reading the clock", async () => {
    await expect(createOwnedShelter(actor, { shelterType: "tent", maxOccupants: 1 })).rejects.toMatchObject({
      code: "validation",
    });
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
  it("rejects duplicate ownership before any write", async () => {
    mocks.existing.mockResolvedValue({ id: "existing" });
    await expect(
      createOwnedShelter(actor, { year: 2027, shelterType: "tent", maxOccupants: 1, completeWizard: true }),
    ).rejects.toMatchObject({ code: "conflict" });
    expect(mocks.insert).not.toHaveBeenCalled();
  });
  it("rejects cross-org invitees without partially creating a shelter", async () => {
    mocks.select.mockReturnValueOnce(query([{ id: "self" }])).mockReturnValueOnce(query([]));
    await expect(
      createOwnedShelter(actor, {
        year: 2027,
        shelterType: "tent",
        maxOccupants: 2,
        mateUserIds: ["other-org"],
        completeWizard: true,
      }),
    ).rejects.toMatchObject({ code: "not_found" });
    expect(mocks.insert).not.toHaveBeenCalled();
  });
  it("checks the owner and every invitee's event eligibility in one query", async () => {
    mocks.select
      .mockReturnValueOnce(query([{ id: "self" }]))
      .mockReturnValueOnce(query([{ id: "mate-a" }, { id: "mate-b" }]));
    mocks.eligibleIds.mockResolvedValue(new Set(["self", "mate-a"]));
    await expect(
      createOwnedShelter(actor, {
        eventId: "event-1",
        shelterType: "tent",
        maxOccupants: 3,
        mateUserIds: ["mate-a", "mate-b"],
        completeWizard: true,
      }),
    ).rejects.toMatchObject({ code: "validation" });
    expect(mocks.eligibleIds).toHaveBeenCalledOnce();
    expect(mocks.eligibleIds).toHaveBeenCalledWith(tx, {
      orgId: "org-a",
      eventId: "event-1",
      profileIds: ["self", "mate-a", "mate-b"],
    });
    expect(mocks.insert).not.toHaveBeenCalled();
  });
  it("marks only the event's participation after an event create commits (playa-0i3qp.11.5.5)", async () => {
    mocks.eligibleIds.mockResolvedValue(new Set(["self"]));
    await createOwnedShelter(actor, { eventId: "event-1", shelterType: "tent", maxOccupants: 1, completeWizard: true });
    expect(mocks.transaction).toHaveBeenCalledTimes(2);
    expect(mocks.writeParticipation).toHaveBeenCalledOnce();
    expect(mocks.writeParticipation).toHaveBeenCalledWith(
      tx,
      { orgId: "org-a", profileId: "self", scope: { eventId: "event-1" } },
      { shelterWizardDone: true },
      { create: false },
    );
    const [createTx, wizardTx] = mocks.transaction.mock.invocationCallOrder;
    const [write] = mocks.writeParticipation.mock.invocationCallOrder;
    expect(write).toBeGreaterThan(wizardTx);
    expect(wizardTx).toBeGreaterThan(createTx);
  });
  it("keeps an event shelter when marking the wizard fails after commit", async () => {
    mocks.eligibleIds.mockResolvedValue(new Set(["self"]));
    mocks.writeParticipation.mockRejectedValue(new Error("connection dropped"));
    await expect(
      createOwnedShelter(actor, { eventId: "event-1", shelterType: "tent", maxOccupants: 1, completeWizard: true }),
    ).resolves.toMatchObject({ shelterId: "shelter" });
    expect(mocks.log).toHaveBeenCalledWith(expect.any(Error), {
      action: "createOwnedShelter.wizardDone",
      extra: { shelterId: "shelter" },
    });
  });
  it("refuses an event create when the owner is not attending", async () => {
    mocks.eligibleIds.mockResolvedValue(new Set());
    await expect(
      createOwnedShelter(actor, { eventId: "event-1", shelterType: "tent", maxOccupants: 1, completeWizard: true }),
    ).rejects.toMatchObject({ code: "forbidden" });
    expect(mocks.insert).not.toHaveBeenCalled();
  });
  it("requires ownership for an update even if the shelter is in the same org", async () => {
    mocks.select
      .mockReturnValueOnce(query([{ id: "self" }]))
      .mockReturnValueOnce(query([{ id: "shelter", ownerUserId: "other", eventId: null }]));
    await expect(updateOwnedShelter(actor, "shelter", { name: "Changed" })).rejects.toMatchObject({
      code: "forbidden",
    });
    expect(mocks.update).not.toHaveBeenCalled();
  });
  it("deletes RV addons using the shelter year and organization", async () => {
    mocks.select
      .mockReturnValueOnce(query([{ id: "self" }]))
      .mockReturnValueOnce(
        query([{ id: "shelter", ownerUserId: "self", shelterType: "rv", year: 2024, eventId: null }]),
      );
    await expect(deleteOwnedShelter(actor, "shelter")).resolves.toEqual({ shelterType: "rv" });
    const condition = mocks.remove.mock.results[0].value.where.mock.calls[0][0];
    expect(new PgDialect().sqlToQuery(condition).params).toEqual(
      expect.arrayContaining(["org-a", "self", "addon", 2024]),
    );
  });
  it("keeps wizard completion when optional public listing creation fails", async () => {
    mocks.share.mockRejectedValue(new Error("marketplace offline"));
    await expect(
      createOwnedShelter(actor, {
        year: 2027,
        shelterType: "tent",
        name: "Tent",
        maxOccupants: 1,
        completeWizard: true,
        hasSpaceForOthers: true,
      }),
    ).resolves.toEqual({ shelterId: "shelter", shareUrl: null });
    expect(mocks.share).toHaveBeenCalledWith(expect.objectContaining({ supabaseUserId: "auth-self" }));
    expect(mocks.log).toHaveBeenCalledOnce();
  });
});

it("removes the explicit payer's year-scoped addon when RV amperage is cleared", async () => {
  profileLocks.shelterRvPayer.mockResolvedValueOnce("payer");
  mocks.select.mockReturnValueOnce(query([{ id: "self" }])).mockReturnValueOnce(
    query([
      {
        id: "shelter",
        ownerUserId: "self",
        rvDuesPayerUserId: "payer",
        shelterType: "rv",
        rvAmperage: 30,
        year: 2024,
        eventId: null,
      },
    ]),
  );
  await expect(updateOwnedShelter(actor, "shelter", { rvAmperage: null })).resolves.toEqual({
    updated: true,
    feesRecalculated: true,
  });
  const condition = mocks.remove.mock.results[0].value.where.mock.calls[0][0];
  expect(new PgDialect().sqlToQuery(condition).params).toEqual(
    expect.arrayContaining(["org-a", "payer", 2024, "addon"]),
  );
  expect(mocks.insert).not.toHaveBeenCalled();
});
it("recalculates the explicit payer's addon when amperage changes", async () => {
  profileLocks.shelterRvPayer.mockResolvedValueOnce("payer");
  mocks.select.mockReturnValueOnce(query([{ id: "self" }])).mockReturnValueOnce(
    query([
      {
        id: "shelter",
        ownerUserId: "self",
        rvDuesPayerUserId: "payer",
        shelterType: "rv",
        rvAmperage: 30,
        year: 2024,
        eventId: null,
      },
    ]),
  );
  await expect(updateOwnedShelter(actor, "shelter", { rvAmperage: 50 })).resolves.toEqual({
    updated: true,
    feesRecalculated: true,
  });
  expect(values).toHaveBeenCalledWith(
    expect.objectContaining({ orgId: "org-a", userId: "payer", year: 2024, feeType: "addon" }),
  ); // The separate payer is locked with the owner, before the shelter (playa-0i3qp.11.2.33).
  expect(profileLocks.lockShelterProfiles).toHaveBeenCalledWith(expect.anything(), "org-a", ["self", "payer"]);
});
it("refuses an update when the shelter's payer changed between the read and the lock (playa-0i3qp.11.2.33)", async () => {
  profileLocks.shelterRvPayer.mockResolvedValueOnce("old-payer");
  mocks.select.mockReturnValueOnce(query([{ id: "self" }])).mockReturnValueOnce(
    query([
      {
        id: "shelter",
        ownerUserId: "self",
        rvDuesPayerUserId: "payer",
        shelterType: "rv",
        rvAmperage: 30,
        year: 2024,
        eventId: null,
      },
    ]),
  );
  await expect(updateOwnedShelter(actor, "shelter", { rvAmperage: 50 })).rejects.toMatchObject({ code: "conflict" });
  expect(mocks.insert).not.toHaveBeenCalled();
});
function rvShelter(overrides: Record<string, unknown> = {}) {
  return {
    id: "shelter",
    ownerUserId: "self",
    rvDuesPayerUserId: null,
    shelterType: "rv",
    rvAmperage: 30,
    year: 2024,
    eventId: null,
    ...overrides,
  };
}
it("looks up the annual RV tier with event_id IS NULL, so an event tier carrying the year never matches", async () => {
  // Arrange
  mocks.select.mockReturnValueOnce(query([{ id: "self" }])).mockReturnValueOnce(query([rvShelter()]));

  // Act
  await updateOwnedShelter(actor, "shelter", { rvAmperage: 50 });

  // Assert
  const where = new PgDialect().sqlToQuery(mocks.tier.mock.calls[0][0].where);
  expect(where.sql).toContain('"fee_tiers"."event_id" is null');
  expect(where.params).toEqual(expect.arrayContaining(["org-a", 2024, "rv_50amp"]));
});
it("aborts an annual amperage change when the year has no RV tier, naming the tier and year", async () => {
  // Arrange
  mocks.tier.mockResolvedValue(undefined);
  mocks.select.mockReturnValueOnce(query([{ id: "self" }])).mockReturnValueOnce(query([rvShelter()]));

  // Act
  const result = updateOwnedShelter(actor, "shelter", { rvAmperage: 50 });

  // Assert
  await expect(result).rejects.toMatchObject({
    code: "validation",
    message: expect.stringMatching(/"rv_50amp".*RV 50 amp add-on.*the 2024 camp year/),
  });
  expect(mocks.insert).not.toHaveBeenCalled();
  expect(mocks.event).not.toHaveBeenCalled();
});
it("aborts an event amperage change when the event has no RV tier, naming the tier and event", async () => {
  // Arrange
  mocks.tier.mockResolvedValue(undefined);
  mocks.select
    .mockReturnValueOnce(query([{ id: "self" }]))
    .mockReturnValueOnce(query([rvShelter({ year: null, eventId: "event-a" })]));

  // Act
  const result = updateOwnedShelter(actor, "shelter", { rvAmperage: 50 }, "event-a");

  // Assert
  await expect(result).rejects.toMatchObject({
    code: "validation",
    message: expect.stringMatching(/"rv_50amp".*Burn 2026/),
  });
  const eventWhere = new PgDialect().sqlToQuery(mocks.event.mock.calls[0][0].where);
  expect(eventWhere.params).toEqual(expect.arrayContaining(["event-a", "org-a"]));
  expect(mocks.insert).not.toHaveBeenCalled();
});

describe("owner shelter writes on an archived event (playa-0i3qp.11.2.33)", () => {
  const readOnly = Object.assign(new Error("This event is archived and read-only"), { code: "EVENT_READ_ONLY" });
  const eventShelter = { id: "shelter", ownerUserId: "self", shelterType: "rv", year: null, eventId: "event-1" };
  beforeEach(() => {
    mocks.select.mockReturnValueOnce(query([{ id: "self" }])).mockReturnValueOnce(query([eventShelter]));
  });

  it("refuses an update before any write, checking the shelter's event inside the transaction", async () => {
    mocks.assertWritable.mockRejectedValueOnce(readOnly);
    await expect(updateOwnedShelter(actor, "shelter", { name: "Late" }, "event-1")).rejects.toBe(readOnly);
    expect(mocks.assertWritable).toHaveBeenCalledWith(tx, "org-a", "event-1");
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it("refuses a delete before removing the shelter or its add-on fee", async () => {
    mocks.assertWritable.mockRejectedValueOnce(readOnly);
    await expect(deleteOwnedShelter(actor, "shelter", "event-1")).rejects.toBe(readOnly);
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it("checks only after ownership, so a non-owner still gets forbidden", async () => {
    mocks.select.mockReset();
    mocks.select
      .mockReturnValueOnce(query([{ id: "self" }]))
      .mockReturnValueOnce(query([{ ...eventShelter, ownerUserId: "other" }]));
    await expect(deleteOwnedShelter(actor, "shelter", "event-1")).rejects.toMatchObject({ code: "forbidden" });
    expect(mocks.assertWritable).not.toHaveBeenCalled();
  });

  // ADR-128 B': a draft event's shelters are admin-only, so a member sees not-found, even a non-owner
  // who would otherwise learn from "forbidden" that the shelter exists.
  it("answers not_found, before forbidden, when a member writes to a draft event's shelter", async () => {
    mocks.event.mockResolvedValue({ status: "draft" });
    mocks.select.mockReset();
    mocks.select
      .mockReturnValueOnce(query([{ id: "self" }]))
      .mockReturnValueOnce(query([{ ...eventShelter, ownerUserId: "other" }]));
    const member = { ...actor, hideDrafts: true };
    await expect(deleteOwnedShelter(member, "shelter", "event-1")).rejects.toMatchObject({ code: "not_found" });
    expect(mocks.assertWritable).not.toHaveBeenCalled();
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it("lets an admin (hideDrafts false) update a draft event's shelter", async () => {
    mocks.event.mockResolvedValue({ status: "draft" });
    await updateOwnedShelter(actor, "shelter", { name: "Draft" }, "event-1");
    expect(mocks.update).toHaveBeenCalled();
  });
});

describe("owner shelter create on an event: event lock before eligibility (playa-0i3qp.11.2.33)", () => {
  const readOnly = Object.assign(new Error("This event is archived and read-only"), { code: "EVENT_READ_ONLY" });
  const create = () =>
    createOwnedShelter(actor, {
      eventId: "event-1",
      shelterType: "tent",
      maxOccupants: 2,
      mateUserIds: ["mate-a"],
      completeWizard: true,
    });

  it("refuses an archived event before querying anyone's eligibility or writing", async () => {
    mocks.assertWritable.mockRejectedValueOnce(readOnly);
    await expect(create()).rejects.toBe(readOnly);
    expect(mocks.assertWritable).toHaveBeenCalledWith(tx, "org-a", "event-1");
    expect(mocks.eligibleIds).not.toHaveBeenCalled();
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it("locks the event before the eligibility query locks the invitees' participations", async () => {
    mocks.eligibleIds.mockResolvedValue(new Set());
    await expect(create()).rejects.toMatchObject({ code: "forbidden" });
    const [lock] = mocks.assertWritable.mock.invocationCallOrder;
    const [eligibility] = mocks.eligibleIds.mock.invocationCallOrder;
    expect(lock).toBeLessThan(eligibility as number);
    // The org first, before the owner's profile lock and the event (lock lattice).
    const [org] = lockOrg.mock.invocationCallOrder;
    expect(org).toBeLessThan(lock as number);
  });
});
