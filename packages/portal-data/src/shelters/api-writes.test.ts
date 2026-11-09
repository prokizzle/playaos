import { beforeEach, describe, expect, it, vi } from "vitest";

/** The /api/v1/shelters writes refuse an archived event on their own transaction, in lock order. */
const m = vi.hoisted(() => {
  const calls: string[] = [];
  const tx = { tag: "tx" };
  const record =
    (name: string, value?: unknown) =>
    async (..._args: unknown[]) => {
      calls.push(name);
      return value;
    };
  return {
    calls,
    tx,
    orgLock: vi.fn(record("org")),
    profileLock: vi.fn(record("profiles")),
    shelterLock: vi.fn(),
    assignmentLock: vi.fn(),
    writable: vi.fn(),
    updateShelter: vi.fn(),
    assign: vi.fn(),
    updateStatus: vi.fn(),
  };
});

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { transaction: vi.fn((work: (tx: unknown) => Promise<unknown>) => work(m.tx)) },
}));
vi.mock("@playa-os/db", () => ({
  lockShelterInScope: m.shelterLock,
  lockMemberAssignmentInScope: m.assignmentLock,
  updateShelterById: m.updateShelter,
  assignMemberToShelter: m.assign,
  updateMemberShelterStatus: m.updateStatus,
}));
vi.mock("../participation/org-lock", () => ({ lockOrgKeyShare: m.orgLock }));
vi.mock("./profile-lock", () => ({ lockShelterProfiles: m.profileLock }));
vi.mock("../org/event-writable", () => ({ assertEventWritable: m.writable }));

const { assignMemberToShelterChecked, updateMemberShelterStatusChecked, updateShelterFields } = await import(
  "./api-writes"
);
const { EventReadOnlyError } = await import("@playa-os/portal-infra/errors/errors");

const ORG = "11111111-1111-4111-8111-111111111111";
const SHELTER = "33333333-3333-4333-8333-333333333333";
const MEMBER = "44444444-4444-4444-8444-444444444444";
const EVENT = "22222222-2222-4222-8222-222222222222";
const SCOPE = { eventId: EVENT };

function step(name: string, value?: unknown) {
  return async () => {
    m.calls.push(name);
    return value;
  };
}

beforeEach(() => {
  m.calls.length = 0;
  m.shelterLock.mockReset().mockImplementation(step("shelter", { eventId: EVENT }));
  m.assignmentLock.mockReset().mockImplementation(step("assignment", { eventId: EVENT }));
  m.writable.mockReset().mockImplementation(step("event"));
  m.updateShelter.mockReset().mockImplementation(step("write", { id: SHELTER }));
  m.assign.mockReset().mockImplementation(step("write", { assignment: { id: "a-1" } }));
  m.updateStatus.mockReset().mockImplementation(step("write", { id: "a-1" }));
});

describe("updateShelterFields", () => {
  it("locks the org, then the shelter, then the event, then writes on the same tx", async () => {
    // Act
    const result = await updateShelterFields(ORG, SHELTER, { name: "Dome" }, SCOPE);

    // Assert
    expect(result).toEqual({ id: SHELTER });
    expect(m.calls).toEqual(["org", "shelter", "event", "write"]);
    expect(m.shelterLock).toHaveBeenCalledWith(m.tx, ORG, SHELTER, SCOPE);
    expect(m.writable).toHaveBeenCalledWith(m.tx, ORG, EVENT);
    expect(m.updateShelter).toHaveBeenCalledWith(SHELTER, ORG, { name: "Dome" }, SCOPE, m.tx);
  });

  it("refuses an archived event without writing", async () => {
    // Arrange
    m.writable.mockRejectedValue(new EventReadOnlyError(EVENT));

    // Act
    const attempt = updateShelterFields(ORG, SHELTER, { name: "Dome" }, SCOPE);

    // Assert
    await expect(attempt).rejects.toBeInstanceOf(EventReadOnlyError);
    expect(m.updateShelter).not.toHaveBeenCalled();
  });

  it("answers not-found for a shelter missing from the scope without running the update", async () => {
    // Arrange
    m.shelterLock.mockImplementation(step("shelter", undefined));

    // Act
    const result = await updateShelterFields(ORG, SHELTER, { name: "Dome" }, SCOPE);

    // Assert: an unlocked UPDATE could match a shelter committed after the lock, unchecked.
    expect(result).toBeUndefined();
    expect(m.writable).not.toHaveBeenCalled();
    expect(m.updateShelter).not.toHaveBeenCalled();
  });

  it("checks an annual shelter's null event, which passes", async () => {
    // Arrange
    m.shelterLock.mockImplementation(step("shelter", { eventId: null }));

    // Act
    await updateShelterFields(ORG, SHELTER, { name: "Dome" }, { year: 2026 });

    // Assert
    expect(m.writable).toHaveBeenCalledWith(m.tx, ORG, null);
  });
});

describe("assignMemberToShelterChecked", () => {
  it("locks the org, then the member's profile, then the shelter, then the event, then inserts", async () => {
    // Act
    const result = await assignMemberToShelterChecked(ORG, SHELTER, MEMBER, SCOPE);

    // Assert
    expect(result).toEqual({ assignment: { id: "a-1" } });
    expect(m.calls).toEqual(["org", "profiles", "shelter", "event", "write"]);
    expect(m.profileLock).toHaveBeenCalledWith(m.tx, ORG, [MEMBER]);
    expect(m.assign).toHaveBeenCalledWith(ORG, SHELTER, MEMBER, SCOPE, m.tx);
  });

  it("refuses an archived event without inserting", async () => {
    // Arrange
    m.writable.mockRejectedValue(new EventReadOnlyError(EVENT));

    // Act
    const attempt = assignMemberToShelterChecked(ORG, SHELTER, MEMBER, SCOPE);

    // Assert
    await expect(attempt).rejects.toBeInstanceOf(EventReadOnlyError);
    expect(m.assign).not.toHaveBeenCalled();
  });

  it("answers notFound for a shelter missing from the scope without inserting", async () => {
    // Arrange
    m.shelterLock.mockImplementation(step("shelter", undefined));

    // Act
    const result = await assignMemberToShelterChecked(ORG, SHELTER, MEMBER, SCOPE);

    // Assert
    expect(result).toEqual({ conflict: false, notFound: true, memberNotFound: false, assignment: undefined });
    expect(m.writable).not.toHaveBeenCalled();
    expect(m.assign).not.toHaveBeenCalled();
  });
});

describe("updateMemberShelterStatusChecked", () => {
  it("locks the org, then the assignment, then the event, then updates on the same tx", async () => {
    // Act
    const result = await updateMemberShelterStatusChecked(ORG, MEMBER, SHELTER, "declined", SCOPE);

    // Assert
    expect(result).toEqual({ id: "a-1" });
    expect(m.calls).toEqual(["org", "assignment", "event", "write"]);
    expect(m.assignmentLock).toHaveBeenCalledWith(m.tx, ORG, MEMBER, SHELTER, SCOPE);
    expect(m.updateStatus).toHaveBeenCalledWith(ORG, MEMBER, SHELTER, "declined", SCOPE, m.tx);
  });

  it("refuses an archived event without updating", async () => {
    // Arrange
    m.writable.mockRejectedValue(new EventReadOnlyError(EVENT));

    // Act
    const attempt = updateMemberShelterStatusChecked(ORG, MEMBER, SHELTER, "confirmed", SCOPE);

    // Assert
    await expect(attempt).rejects.toBeInstanceOf(EventReadOnlyError);
    expect(m.updateStatus).not.toHaveBeenCalled();
  });

  it("answers not-found for a missing assignment without running the update", async () => {
    // Arrange
    m.assignmentLock.mockImplementation(step("assignment", undefined));

    // Act
    const result = await updateMemberShelterStatusChecked(ORG, MEMBER, SHELTER, "confirmed", SCOPE);

    // Assert: an unlocked UPDATE could match an assignment committed after the lock, unchecked.
    expect(result).toBeUndefined();
    expect(m.writable).not.toHaveBeenCalled();
    expect(m.updateStatus).not.toHaveBeenCalled();
  });
});
