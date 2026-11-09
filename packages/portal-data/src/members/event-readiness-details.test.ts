import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  order: [] as string[],
  participation: vi.fn(),
  upsert: vi.fn(),
  writable: vi.fn(),
  orgLock: vi.fn(),
  globalParticipation: vi.fn(),
  globalInsert: vi.fn(),
}));

const tx = {
  query: { eventParticipations: { findFirst: m.participation } },
  insert: () => ({ values: () => ({ onConflictDoUpdate: m.upsert }) }),
};
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    transaction: async (callback: (t: typeof tx) => Promise<unknown>) => callback(tx),
    query: { eventParticipations: { findFirst: m.globalParticipation } },
    insert: m.globalInsert,
  },
}));
vi.mock("../org/event-writable", () => ({ assertEventWritable: m.writable }));
vi.mock("../participation/org-lock", () => ({ lockOrgKeyShare: m.orgLock }));
vi.mock("../shifts/release-event-seats", () => ({ releaseEventShiftSeats: vi.fn() }));

import { EventReadOnlyError } from "@playa-os/portal-infra/errors";

import { updateMemberCampParticipationDetails } from "./event-readiness";

const INPUT = { orgId: "org-1", eventId: "event-1", profileId: "profile-1", details: { shelterWizardDone: true } };

beforeEach(() => {
  vi.resetAllMocks();
  m.order.length = 0;
  m.orgLock.mockImplementation(async () => void m.order.push("org"));
  m.writable.mockImplementation(async () => void m.order.push("event"));
  m.participation.mockImplementation(async () => {
    m.order.push("participation");
    return { id: "participation-1" };
  });
  m.upsert.mockImplementation(async () => void m.order.push("upsert"));
});

describe("updateMemberCampParticipationDetails (ADR-132, playa-0i3qp.11.2.33)", () => {
  it("locks the org, then holds the event, then reads and upserts the details, all on one transaction", async () => {
    // Act
    await updateMemberCampParticipationDetails(INPUT);

    // Assert
    expect(m.order).toEqual(["org", "event", "participation", "upsert"]);
    expect(m.orgLock).toHaveBeenCalledWith(tx, "org-1");
    expect(m.writable).toHaveBeenCalledWith(tx, "org-1", "event-1");
    expect(m.globalParticipation).not.toHaveBeenCalled();
    expect(m.globalInsert).not.toHaveBeenCalled();
  });

  it("refuses an archived event before any read or write", async () => {
    // Arrange
    m.writable.mockRejectedValue(new EventReadOnlyError("event-1"));

    // Act / Assert
    await expect(updateMemberCampParticipationDetails(INPUT)).rejects.toBeInstanceOf(EventReadOnlyError);
    expect(m.participation).not.toHaveBeenCalled();
    expect(m.upsert).not.toHaveBeenCalled();
  });

  it("throws not found without writing when the member has no participation", async () => {
    // Arrange
    m.participation.mockResolvedValue(undefined);

    // Act / Assert
    await expect(updateMemberCampParticipationDetails(INPUT)).rejects.toThrow("Event participation");
    expect(m.upsert).not.toHaveBeenCalled();
  });
});
