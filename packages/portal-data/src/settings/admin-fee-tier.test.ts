import { beforeEach, describe, expect, it, vi } from "vitest";

/** A fee tier edit refuses an archived event inside one transaction, in lock order (playa-0i3qp.11.2.42). */
const m = vi.hoisted(() => ({
  lockFor: vi.fn(),
  updateSet: vi.fn(),
  updateWhere: vi.fn(),
  writable: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock("@playa-os/db/client", () => {
  const tx = {
    select: () => ({ from: () => ({ where: () => ({ limit: () => ({ for: m.lockFor }) }) }) }),
    update: () => ({
      set: (...args: unknown[]) => {
        m.updateSet(...args);
        return { where: m.updateWhere };
      },
    }),
  };
  return {
    dbAdmin: {
      transaction: (work: (t: typeof tx) => unknown) => {
        m.transaction();
        return work(tx);
      },
    },
  };
});
vi.mock("../org/event-writable", () => ({ assertEventWritable: m.writable }));

const { updateAdminCampSettings } = await import("./admin");
const { EventReadOnlyError } = await import("@playa-os/portal-infra/errors/errors");

const ORG = "11111111-1111-4111-8111-111111111111";
const EVENT = "22222222-2222-4222-8222-222222222222";
const TIER = "33333333-3333-4333-8333-333333333333";
const edit = { action: "fee_tier" as const, id: TIER, displayName: "RV 30A", amount: 250 };

beforeEach(() => {
  vi.clearAllMocks();
  m.lockFor.mockReset().mockResolvedValue([{ eventId: EVENT }]);
  m.writable.mockReset().mockResolvedValue(undefined);
  m.updateWhere.mockReset().mockResolvedValue(undefined);
});

describe("updateAdminCampSettings fee_tier", () => {
  it("locks the tier FOR NO KEY UPDATE, then checks its event, then updates, in one transaction", async () => {
    // Act
    await updateAdminCampSettings(ORG, "profile-1", edit, { year: 2027, eventId: EVENT });

    // Assert
    expect(m.transaction).toHaveBeenCalledTimes(1);
    expect(m.lockFor).toHaveBeenCalledWith("no key update");
    expect(m.writable).toHaveBeenCalledWith(expect.anything(), ORG, EVENT);
    expect(m.updateSet).toHaveBeenCalledWith(expect.objectContaining({ displayName: "RV 30A", amount: "250.00" }));
    const [lock] = m.lockFor.mock.invocationCallOrder;
    const [event] = m.writable.mock.invocationCallOrder;
    const [update] = m.updateSet.mock.invocationCallOrder;
    expect(lock).toBeLessThan(event ?? 0);
    expect(event).toBeLessThan(update ?? 0);
  });

  it("refuses an archived event's tier without updating", async () => {
    // Arrange
    m.writable.mockRejectedValue(new EventReadOnlyError(EVENT));

    // Act
    const attempt = updateAdminCampSettings(ORG, "profile-1", edit, { year: 2027, eventId: EVENT });

    // Assert
    await expect(attempt).rejects.toBeInstanceOf(EventReadOnlyError);
    expect(m.updateSet).not.toHaveBeenCalled();
  });

  it("answers not found for a tier missing from the scope without updating", async () => {
    // Arrange
    m.lockFor.mockResolvedValue([]);

    // Act
    const attempt = updateAdminCampSettings(ORG, "profile-1", edit, { year: 2027, eventId: EVENT });

    // Assert: an unlocked UPDATE could match a tier committed after the lock, unchecked.
    await expect(attempt).rejects.toMatchObject({ code: "not_found" });
    expect(m.writable).not.toHaveBeenCalled();
    expect(m.updateSet).not.toHaveBeenCalled();
  });

  it("checks an annual tier's null event, which passes", async () => {
    // Arrange
    m.lockFor.mockResolvedValue([{ eventId: null }]);

    // Act
    await updateAdminCampSettings(ORG, "profile-1", edit, { year: 2026 });

    // Assert
    expect(m.writable).toHaveBeenCalledWith(expect.anything(), ORG, null);
    expect(m.updateSet).toHaveBeenCalled();
  });
});
