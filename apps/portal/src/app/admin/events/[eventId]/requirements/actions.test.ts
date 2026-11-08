import { EventReadOnlyError, ForbiddenError } from "@playa-os/portal-infra/errors/errors";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireOrgContext: vi.fn(),
  requireAdminContext: vi.fn(),
  resolveRenderedAdminEvent: vi.fn(),
  createEventRequirement: vi.fn(),
  updateEventRequirement: vi.fn(),
  eventChecklist: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: mocks.requireOrgContext,
  requireAdminContext: mocks.requireAdminContext,
}));
vi.mock("@/lib/request-event-context", () => ({ resolveRenderedAdminEvent: mocks.resolveRenderedAdminEvent }));
vi.mock("@playa-os/portal-data/org/event-requirement-writes", async (importActual) => {
  const actual = await importActual<typeof import("@playa-os/portal-data/org/event-requirement-writes")>();
  return {
    // The real schemas, so the action's Zod validation is exercised as shipped.
    createEventRequirementSchema: actual.createEventRequirementSchema,
    updateEventRequirementSchema: actual.updateEventRequirementSchema,
    createEventRequirement: mocks.createEventRequirement,
    updateEventRequirement: mocks.updateEventRequirement,
  };
});
vi.mock("@playa-os/portal-infra/cache", () => ({ invalidate: { eventChecklist: mocks.eventChecklist } }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn(), logWarning: vi.fn() }));

import { createEventRequirementAction, updateEventRequirementAction } from "./actions";

const ADMIN = {
  orgId: "org-1",
  profileId: "admin-1",
  userId: "admin-1",
  supabaseUserId: "sb-1",
  role: "admin",
  email: "a@example.com",
};
const EVENT_ID = "11111111-1111-4111-8111-111111111111";
const REQUIREMENT_ID = "22222222-2222-4222-8222-222222222222";

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.requireOrgContext.mockResolvedValue({ ...ADMIN, role: "member" });
  mocks.requireAdminContext.mockResolvedValue(ADMIN);
  mocks.resolveRenderedAdminEvent.mockResolvedValue({ id: EVENT_ID, status: "published" });
  mocks.createEventRequirement.mockResolvedValue({ id: REQUIREMENT_ID, templateVersion: 1 });
  mocks.updateEventRequirement.mockResolvedValue({ id: REQUIREMENT_ID, templateVersion: 1 });
});

describe("createEventRequirementAction", () => {
  it("adds an item for the admin's own org on an event they manage, then invalidates", async () => {
    const result = await createEventRequirementAction(EVENT_ID, {
      title: "  Read the safety briefing  ",
      description: "",
      required: true,
    });

    expect(result).toEqual({ success: true, data: { id: REQUIREMENT_ID } });
    expect(mocks.resolveRenderedAdminEvent).toHaveBeenCalledWith(
      { orgId: "org-1", profileId: "admin-1", role: "admin" },
      EVENT_ID,
      "manage",
    );
    expect(mocks.createEventRequirement).toHaveBeenCalledWith({ orgId: "org-1", actorProfileId: "admin-1" }, EVENT_ID, {
      title: "Read the safety briefing",
      description: null,
      required: true,
    });
    expect(mocks.eventChecklist).toHaveBeenCalledWith(EVENT_ID);
  });

  it("refuses a non-admin before reading the event or writing", async () => {
    mocks.requireAdminContext.mockRejectedValue(new ForbiddenError("Admin access required"));

    const result = await createEventRequirementAction(EVENT_ID, { title: "Item" });

    expect(result).toMatchObject({ success: false, code: "FORBIDDEN" });
    expect(mocks.resolveRenderedAdminEvent).not.toHaveBeenCalled();
    expect(mocks.createEventRequirement).not.toHaveBeenCalled();
    expect(mocks.requireOrgContext).not.toHaveBeenCalled();
  });

  it("refuses an event outside the admin's org", async () => {
    mocks.resolveRenderedAdminEvent.mockRejectedValue(new ForbiddenError("Event is not available"));

    expect(await createEventRequirementAction(EVENT_ID, { title: "Item" })).toMatchObject({
      success: false,
      code: "FORBIDDEN",
    });
    expect(mocks.createEventRequirement).not.toHaveBeenCalled();
  });

  it("never reads an org or actor from the input", async () => {
    await createEventRequirementAction(EVENT_ID, { title: "Item", orgId: "org-evil", actorProfileId: "x" });

    expect(mocks.createEventRequirement).toHaveBeenCalledWith({ orgId: "org-1", actorProfileId: "admin-1" }, EVENT_ID, {
      title: "Item",
    });
  });

  it.each([
    ["a blank title", { title: "   " }],
    ["a title over 200 characters", { title: "x".repeat(201) }],
    ["a description over 2000 characters", { title: "Item", description: "x".repeat(2001) }],
    ["a non-boolean required flag", { title: "Item", required: "yes" }],
    ["no input", null],
  ])("rejects %s with a validation error", async (_label, input) => {
    const result = await createEventRequirementAction(EVENT_ID, input);

    expect(result).toMatchObject({ success: false, code: "VALIDATION" });
    expect(mocks.createEventRequirement).not.toHaveBeenCalled();
    expect(mocks.eventChecklist).not.toHaveBeenCalled();
  });

  it("rejects a malformed event id before resolving it", async () => {
    expect(await createEventRequirementAction("not-a-uuid", { title: "Item" })).toMatchObject({
      success: false,
      code: "VALIDATION",
    });
    expect(mocks.resolveRenderedAdminEvent).not.toHaveBeenCalled();
  });

  it("surfaces the data layer's archived-event refusal as read-only, with its copy", async () => {
    mocks.createEventRequirement.mockRejectedValue(new EventReadOnlyError());

    expect(await createEventRequirementAction(EVENT_ID, { title: "Item" })).toMatchObject({
      success: false,
      code: "EVENT_READ_ONLY",
      error: "This event is archived and read-only",
    });
    expect(mocks.eventChecklist).not.toHaveBeenCalled();
  });
});

describe("updateEventRequirementAction", () => {
  it("passes an explicit re-acknowledgment through and returns the new version", async () => {
    mocks.updateEventRequirement.mockResolvedValue({ id: REQUIREMENT_ID, templateVersion: 3 });

    const result = await updateEventRequirementAction(EVENT_ID, REQUIREMENT_ID, {
      title: "Read the updated briefing",
      description: null,
      required: false,
      requireReacknowledgment: true,
    });

    expect(result).toEqual({ success: true, data: { id: REQUIREMENT_ID, templateVersion: 3 } });
    expect(mocks.updateEventRequirement).toHaveBeenCalledWith(
      { orgId: "org-1", actorProfileId: "admin-1" },
      EVENT_ID,
      REQUIREMENT_ID,
      { title: "Read the updated briefing", description: null, required: false, requireReacknowledgment: true },
    );
    expect(mocks.eventChecklist).toHaveBeenCalledWith(EVENT_ID);
  });

  it("refuses a non-admin", async () => {
    mocks.requireAdminContext.mockRejectedValue(new ForbiddenError("Admin access required"));

    expect(await updateEventRequirementAction(EVENT_ID, REQUIREMENT_ID, { title: "Item" })).toMatchObject({
      success: false,
      code: "FORBIDDEN",
    });
    expect(mocks.updateEventRequirement).not.toHaveBeenCalled();
  });

  it("rejects a malformed requirement id", async () => {
    expect(await updateEventRequirementAction(EVENT_ID, "nope", { title: "Item" })).toMatchObject({
      success: false,
      code: "VALIDATION",
    });
    expect(mocks.updateEventRequirement).not.toHaveBeenCalled();
  });

  it("rejects a non-boolean re-acknowledgment flag", async () => {
    expect(
      await updateEventRequirementAction(EVENT_ID, REQUIREMENT_ID, { title: "Item", requireReacknowledgment: "on" }),
    ).toMatchObject({ success: false, code: "VALIDATION" });
    expect(mocks.updateEventRequirement).not.toHaveBeenCalled();
  });
});
