import { ConflictError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireOrgContext: vi.fn(),
  requireAdminContext: vi.fn(),
  registerForEvent: vi.fn(),
  cancelEventRegistration: vi.fn(),
  completeEventChecklistItem: vi.fn(),
  eventParticipation: vi.fn(),
  eventChecklist: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: mocks.requireOrgContext,
  requireAdminContext: mocks.requireAdminContext,
}));
vi.mock("@playa-os/portal-data/members/event-registration", () => ({
  registerForEvent: mocks.registerForEvent,
  cancelEventRegistration: mocks.cancelEventRegistration,
}));
vi.mock("@playa-os/portal-data/members/event-checklist", () => ({
  completeEventChecklistItem: mocks.completeEventChecklistItem,
}));
vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: { eventParticipation: mocks.eventParticipation, eventChecklist: mocks.eventChecklist },
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn(), logWarning: vi.fn() }));

import { cancelEventRegistrationAction, completeChecklistItemAction, registerForEventAction } from "./actions";

const CTX = {
  orgId: "org-1",
  profileId: "profile-1",
  userId: "profile-1",
  supabaseUserId: "sb-1",
  role: "member",
  email: "v@example.com",
};
const EVENT_ID = "11111111-1111-4111-8111-111111111111";
const REQUIREMENT_ID = "22222222-2222-4222-8222-222222222222";

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.requireOrgContext.mockResolvedValue(CTX);
  mocks.requireAdminContext.mockResolvedValue({ ...CTX, role: "admin" });
});

describe("registerForEventAction", () => {
  it("registers the session's own profile in the session's org, then invalidates", async () => {
    mocks.registerForEvent.mockResolvedValue({ participationId: "p-1", status: "confirmed", changed: true });

    const result = await registerForEventAction(EVENT_ID);

    expect(result).toEqual({ success: true, data: { status: "confirmed", changed: true } });
    expect(mocks.registerForEvent).toHaveBeenCalledWith({ orgId: "org-1", profileId: "profile-1", eventId: EVENT_ID });
    expect(mocks.eventParticipation).toHaveBeenCalledTimes(1);
    expect(mocks.eventChecklist).toHaveBeenCalledWith(EVENT_ID);
  });

  it("ignores any extra ids a caller smuggles in: only the event id is read", async () => {
    mocks.registerForEvent.mockResolvedValue({ participationId: "p-1", status: "pending", changed: true });
    const smuggled = registerForEventAction as unknown as (
      ...args: unknown[]
    ) => ReturnType<typeof registerForEventAction>;

    await smuggled(EVENT_ID, { orgId: "org-evil", profileId: "someone-else" });

    expect(mocks.registerForEvent).toHaveBeenCalledWith({ orgId: "org-1", profileId: "profile-1", eventId: EVENT_ID });
  });

  it("treats a duplicate submission as a successful no-op and still invalidates", async () => {
    mocks.registerForEvent.mockResolvedValue({ participationId: "p-1", status: "confirmed", changed: false });

    const result = await registerForEventAction(EVENT_ID);

    expect(result).toEqual({ success: true, data: { status: "confirmed", changed: false } });
    // Another tab may have changed the registration; the page must re-read it.
    expect(mocks.eventParticipation).toHaveBeenCalledTimes(1);
    expect(mocks.eventChecklist).toHaveBeenCalledWith(EVENT_ID);
  });

  it("rejects a malformed event id before touching the data layer", async () => {
    const result = await registerForEventAction("not-a-uuid");

    expect(result).toMatchObject({ success: false, code: "VALIDATION" });
    expect(mocks.registerForEvent).not.toHaveBeenCalled();
  });

  it("reports a draft or unknown event as not found", async () => {
    mocks.registerForEvent.mockRejectedValue(new NotFoundError("Event", EVENT_ID));

    expect(await registerForEventAction(EVENT_ID)).toMatchObject({ success: false, code: "NOT_FOUND" });
  });

  it("passes the data layer's rule errors through as safe messages", async () => {
    mocks.registerForEvent.mockRejectedValue(new ValidationError("This event is invite-only."));
    expect(await registerForEventAction(EVENT_ID)).toMatchObject({
      success: false,
      code: "VALIDATION",
      error: "This event is invite-only.",
    });

    mocks.registerForEvent.mockRejectedValue(new ConflictError("This event is archived and read-only."));
    expect(await registerForEventAction(EVENT_ID)).toMatchObject({ success: false, code: "CONFLICT" });
  });

  it("fails closed when there is no session", async () => {
    mocks.requireOrgContext.mockRejectedValue(new Error("no session"));

    expect(await registerForEventAction(EVENT_ID)).toMatchObject({ success: false });
    expect(mocks.registerForEvent).not.toHaveBeenCalled();
  });
});

describe("cancelEventRegistrationAction", () => {
  it("cancels the session's own registration and invalidates", async () => {
    mocks.cancelEventRegistration.mockResolvedValue({ participationId: "p-1", status: "cancelled", changed: true });

    const result = await cancelEventRegistrationAction(EVENT_ID);

    expect(result).toEqual({ success: true, data: { status: "cancelled", changed: true } });
    expect(mocks.cancelEventRegistration).toHaveBeenCalledWith({
      orgId: "org-1",
      profileId: "profile-1",
      eventId: EVENT_ID,
    });
    expect(mocks.eventChecklist).toHaveBeenCalledWith(EVENT_ID);
  });

  it("treats cancelling twice as a no-op", async () => {
    mocks.cancelEventRegistration.mockResolvedValue({ participationId: "p-1", status: "cancelled", changed: false });

    expect(await cancelEventRegistrationAction(EVENT_ID)).toMatchObject({ success: true, data: { changed: false } });
    expect(mocks.eventParticipation).toHaveBeenCalledTimes(1);
  });

  it("rejects a malformed event id", async () => {
    expect(await cancelEventRegistrationAction("1; drop table")).toMatchObject({ success: false, code: "VALIDATION" });
    expect(mocks.cancelEventRegistration).not.toHaveBeenCalled();
  });
});

describe("completeChecklistItemAction", () => {
  it("completes the item for the session's own profile at the version shown", async () => {
    mocks.completeEventChecklistItem.mockResolvedValue(undefined);

    const result = await completeChecklistItemAction(EVENT_ID, REQUIREMENT_ID, 2);

    expect(result).toEqual({ success: true, data: undefined });
    expect(mocks.completeEventChecklistItem).toHaveBeenCalledWith({
      orgId: "org-1",
      profileId: "profile-1",
      eventId: EVENT_ID,
      requirementId: REQUIREMENT_ID,
      requirementVersion: 2,
    });
    expect(mocks.eventChecklist).toHaveBeenCalledWith(EVENT_ID);
  });

  it.each([
    ["a malformed requirement id", EVENT_ID, "nope", 1],
    ["a malformed event id", "nope", REQUIREMENT_ID, 1],
    ["a fractional version", EVENT_ID, REQUIREMENT_ID, 1.5],
    ["a zero version", EVENT_ID, REQUIREMENT_ID, 0],
    ["a string version", EVENT_ID, REQUIREMENT_ID, "1"],
  ])("rejects %s with a validation error", async (_label, eventId, requirementId, version) => {
    const result = await completeChecklistItemAction(eventId, requirementId, version as number);

    expect(result).toMatchObject({ success: false, code: "VALIDATION" });
    expect(mocks.completeEventChecklistItem).not.toHaveBeenCalled();
  });

  it("surfaces a conflict when the volunteer has no active registration", async () => {
    mocks.completeEventChecklistItem.mockRejectedValue(
      new ConflictError("Register for this event before completing its checklist."),
    );

    expect(await completeChecklistItemAction(EVENT_ID, REQUIREMENT_ID, 1)).toMatchObject({
      success: false,
      code: "CONFLICT",
    });
    expect(mocks.eventChecklist).not.toHaveBeenCalled();
  });
});
