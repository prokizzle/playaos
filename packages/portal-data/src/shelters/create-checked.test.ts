import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A shelter create refuses an archived event inside its transaction, after the owner profile
 * (playa-0i3qp.11.2.43, context/knowledge/patterns/event-row-lock-order.md).
 */
const m = vi.hoisted(() => ({
  transaction: vi.fn(),
  orgLock: vi.fn(),
  profiles: vi.fn(),
  writable: vi.fn(),
  create: vi.fn(),
  tx: { marker: "tx" },
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    transaction: (work: (tx: unknown) => unknown) => {
      m.transaction();
      return work(m.tx);
    },
  },
}));
vi.mock("@playa-os/db", () => ({ createShelter: m.create }));
vi.mock("../participation/org-lock", () => ({ lockOrgKeyShare: m.orgLock }));
vi.mock("../org/event-writable", () => ({ assertEventWritable: m.writable }));
vi.mock("./profile-lock", () => ({ lockShelterProfiles: m.profiles }));

const { createShelterChecked } = await import("./create-checked");
const { EventReadOnlyError, NotFoundError } = await import("@playa-os/portal-infra/errors/errors");

const ORG = "11111111-1111-4111-8111-111111111111";
const EVENT = "22222222-2222-4222-8222-222222222222";
const OWNER = "33333333-3333-4333-8333-333333333333";
const data = { ownerUserId: OWNER, shelterType: "tent", year: 2027, eventId: EVENT };

beforeEach(() => {
  vi.clearAllMocks();
  m.orgLock.mockReset().mockResolvedValue(undefined);
  m.profiles.mockReset().mockResolvedValue(new Set([OWNER]));
  m.writable.mockReset().mockResolvedValue(undefined);
  m.create.mockReset().mockResolvedValue({ id: "shelter-1" });
});

describe("createShelterChecked", () => {
  it("takes the org, the owner profile, then the event, then inserts on the same transaction", async () => {
    // Act
    const row = await createShelterChecked(ORG, data);

    // Assert
    expect(row).toEqual({ id: "shelter-1" });
    expect(m.transaction).toHaveBeenCalledTimes(1);
    expect(m.orgLock).toHaveBeenCalledWith(m.tx, ORG);
    expect(m.profiles).toHaveBeenCalledWith(m.tx, ORG, [OWNER]);
    expect(m.writable).toHaveBeenCalledWith(m.tx, ORG, EVENT);
    expect(m.create).toHaveBeenCalledWith(ORG, data, m.tx);
    const [org] = m.orgLock.mock.invocationCallOrder;
    const [profile] = m.profiles.mock.invocationCallOrder;
    const [event] = m.writable.mock.invocationCallOrder;
    const [insert] = m.create.mock.invocationCallOrder;
    expect(org).toBeLessThan(profile ?? 0);
    // The insert's owner foreign key takes the profile; reaching it after the event could deadlock
    // with a registration that holds the profile and waits for the event (40P01).
    expect(profile).toBeLessThan(event ?? 0);
    expect(event).toBeLessThan(insert ?? 0);
  });

  it("refuses an archived event without inserting", async () => {
    // Arrange
    m.writable.mockRejectedValue(new EventReadOnlyError(EVENT));

    // Act
    const attempt = createShelterChecked(ORG, data);

    // Assert
    await expect(attempt).rejects.toBeInstanceOf(EventReadOnlyError);
    expect(m.create).not.toHaveBeenCalled();
  });

  it("answers not found for an owner missing from the org, before the event check and without inserting", async () => {
    // Arrange
    m.profiles.mockResolvedValue(new Set());

    // Act
    const attempt = createShelterChecked(ORG, data);

    // Assert
    await expect(attempt).rejects.toBeInstanceOf(NotFoundError);
    expect(m.writable).not.toHaveBeenCalled();
    expect(m.create).not.toHaveBeenCalled();
  });

  it("checks an annual shelter's null event, which passes", async () => {
    // Act
    await createShelterChecked(ORG, { ...data, eventId: null });

    // Assert
    expect(m.writable).toHaveBeenCalledWith(m.tx, ORG, null);
    expect(m.create).toHaveBeenCalled();
  });

  it("checks the year's event for an annual row when the caller names it, and still stores no event", async () => {
    // Act
    await createShelterChecked(ORG, { ...data, eventId: null }, { writableEventId: EVENT });

    // Assert
    expect(m.writable).toHaveBeenCalledWith(m.tx, ORG, EVENT);
    expect(m.create).toHaveBeenCalledWith(ORG, expect.objectContaining({ eventId: null }), m.tx);
  });

  it("refuses an annual row whose named event is archived, without inserting", async () => {
    // Arrange
    m.writable.mockRejectedValue(new EventReadOnlyError(EVENT));

    // Act
    const attempt = createShelterChecked(ORG, { ...data, eventId: null }, { writableEventId: EVENT });

    // Assert
    await expect(attempt).rejects.toBeInstanceOf(EventReadOnlyError);
    expect(m.create).not.toHaveBeenCalled();
  });

  it("lowercases an uppercase owner id for the lock and the insert, since Postgres returns lowercase ids", async () => {
    // Act
    const row = await createShelterChecked(ORG, { ...data, ownerUserId: OWNER.toUpperCase() });

    // Assert: an uppercase id used to miss the lowercase lock result and answer 404.
    expect(row).toEqual({ id: "shelter-1" });
    expect(m.profiles).toHaveBeenCalledWith(m.tx, ORG, [OWNER]);
    expect(m.create).toHaveBeenCalledWith(ORG, expect.objectContaining({ ownerUserId: OWNER }), m.tx);
  });
});
