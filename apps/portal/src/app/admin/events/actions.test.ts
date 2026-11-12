import { unverifiedImportedYearMessage } from "@playa-os/portal-data/settings/camp-year-import-intent";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireAdminContext: vi.fn(),
  requireOrgContext: vi.fn(),
  createOrgEvent: vi.fn(),
  updateOrgEvent: vi.fn(),
  publishOrgEvent: vi.fn(),
  archiveOrgEvent: vi.fn(),
  events: vi.fn(),
  resolveRenderedAdminEvent: vi.fn(),
  decideEventParticipation: vi.fn(),
  eventParticipation: vi.fn(),
  eventDashboard: vi.fn(),
  adminMemberDetail: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: mocks.requireAdminContext,
  requireOrgContext: mocks.requireOrgContext,
}));
vi.mock("@playa-os/portal-data/org/event-writes", () => ({
  createOrgEvent: mocks.createOrgEvent,
  updateOrgEvent: mocks.updateOrgEvent,
  publishOrgEvent: mocks.publishOrgEvent,
  archiveOrgEvent: mocks.archiveOrgEvent,
}));
vi.mock("@/lib/request-event-context", () => ({ resolveRenderedAdminEvent: mocks.resolveRenderedAdminEvent }));
vi.mock("@playa-os/portal-data/members/event-participation-status", () => ({
  PARTICIPATION_DECISIONS: ["confirmed", "waitlisted", "declined"],
  decideEventParticipation: mocks.decideEventParticipation,
}));
vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: {
    eventParticipation: mocks.eventParticipation,
    eventDashboard: mocks.eventDashboard,
    adminMemberDetail: mocks.adminMemberDetail,
    events: mocks.events,
  },
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

import {
  archiveEventAction,
  createEventAction,
  decideParticipation,
  publishEventAction,
  updateEventAction,
} from "./actions";

const ADMIN = { orgId: "org-1", profileId: "admin-1", userId: "admin-1", role: "admin", email: "a@x" };
const PARTICIPATION_ID = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.requireAdminContext.mockResolvedValue(ADMIN);
  mocks.requireOrgContext.mockResolvedValue(ADMIN);
  mocks.resolveRenderedAdminEvent.mockResolvedValue({ id: "event-1", status: "published" });
  mocks.decideEventParticipation.mockResolvedValue({
    participationId: PARTICIPATION_ID,
    profileId: "member-1",
    from: "legacy_unknown",
    to: "confirmed",
  });
});

describe("decideParticipation", () => {
  it("decides a participation of the event the roster was rendered for, then invalidates", async () => {
    const result = await decideParticipation("event-1", PARTICIPATION_ID, "confirmed");

    expect(result).toMatchObject({ success: true, data: { to: "confirmed" } });
    expect(mocks.resolveRenderedAdminEvent).toHaveBeenCalledWith(
      { orgId: "org-1", profileId: "admin-1", role: "admin" },
      "event-1",
      "manage",
    );
    expect(mocks.decideEventParticipation).toHaveBeenCalledWith({
      orgId: "org-1",
      eventId: "event-1",
      participationId: PARTICIPATION_ID,
      decision: "confirmed",
      editorProfileId: "admin-1",
    });
    expect(mocks.eventParticipation).toHaveBeenCalledTimes(1);
    expect(mocks.eventDashboard).toHaveBeenCalledTimes(1);
    expect(mocks.eventDashboard).toHaveBeenCalledWith("event-1");
    expect(mocks.adminMemberDetail).toHaveBeenCalledWith("member-1");
  });

  it("passes the admin's real role, so a scoped admin without manage rights is refused", async () => {
    mocks.requireAdminContext.mockResolvedValue({ ...ADMIN, role: "member" });
    mocks.resolveRenderedAdminEvent.mockRejectedValue(new ForbiddenError());

    const result = await decideParticipation("event-1", PARTICIPATION_ID, "declined");

    expect(result).toMatchObject({ success: false, code: "FORBIDDEN" });
    expect(mocks.resolveRenderedAdminEvent.mock.calls[0][0]).toMatchObject({ role: "member" });
    expect(mocks.decideEventParticipation).not.toHaveBeenCalled();
    expect(mocks.eventParticipation).not.toHaveBeenCalled();
    expect(mocks.eventDashboard).not.toHaveBeenCalled();
  });

  it("leaves every event view cached when the decision is refused", async () => {
    mocks.decideEventParticipation.mockRejectedValue(
      new ConflictError("A confirmed participation cannot be confirmed."),
    );

    const result = await decideParticipation("event-1", PARTICIPATION_ID, "confirmed");

    expect(result).toMatchObject({ success: false });
    expect(mocks.eventParticipation).not.toHaveBeenCalled();
    expect(mocks.eventDashboard).not.toHaveBeenCalled();
  });

  it("requires a rendered event rather than falling back to the current preference", async () => {
    mocks.resolveRenderedAdminEvent.mockResolvedValue(undefined);

    const result = await decideParticipation(null, PARTICIPATION_ID, "confirmed");

    expect(result).toMatchObject({ success: false, code: "VALIDATION" });
    expect(mocks.decideEventParticipation).not.toHaveBeenCalled();
  });

  it.each([
    ["an unknown decision", PARTICIPATION_ID, "cancelled"],
    ["a malformed participation id", "not-a-uuid", "confirmed"],
  ])("rejects %s before touching the event", async (_label, participationId, decision) => {
    const result = await decideParticipation("event-1", participationId, decision);

    expect(result).toMatchObject({ success: false, code: "VALIDATION" });
    expect(mocks.resolveRenderedAdminEvent).not.toHaveBeenCalled();
    expect(mocks.decideEventParticipation).not.toHaveBeenCalled();
  });
});

const EVENT_ID = "22222222-2222-4222-8222-222222222222";
const WRITE_CONTEXT = { orgId: "org-1", actorProfileId: "admin-1" };
const FORM = {
  name: " Regional Burn ",
  slug: "Regional-2027",
  description: "",
  location: "Texas",
  startDate: "2027-04-01",
  endDate: "2027-04-05",
  timezone: "America/Chicago",
  registrationMode: "approval",
  capacity: "120",
};

describe("event write actions", () => {
  beforeEach(() => {
    mocks.createOrgEvent.mockResolvedValue({ id: EVENT_ID, status: "draft" });
    mocks.updateOrgEvent.mockResolvedValue({ id: EVENT_ID, status: "published" });
    mocks.publishOrgEvent.mockResolvedValue({ id: EVENT_ID, status: "published" });
    mocks.archiveOrgEvent.mockResolvedValue({ id: EVENT_ID, status: "archived" });
  });

  it("creates a draft from validated form input with the admin as actor, then invalidates", async () => {
    const result = await createEventAction(FORM);

    expect(result).toEqual({ success: true, data: { id: EVENT_ID, status: "draft" } });
    expect(mocks.createOrgEvent).toHaveBeenCalledWith(WRITE_CONTEXT, {
      name: "Regional Burn",
      slug: "regional-2027",
      description: null,
      location: "Texas",
      startDate: "2027-04-01",
      endDate: "2027-04-05",
      timezone: "America/Chicago",
      registrationMode: "approval",
      capacity: 120,
    });
    expect(mocks.events).toHaveBeenCalledTimes(1);
  });

  it("returns field errors for invalid form input without calling the writer", async () => {
    const result = await createEventAction({ ...FORM, name: " ", slug: "no spaces", capacity: "1.5" });

    expect(result).toMatchObject({
      success: false,
      code: "VALIDATION",
      fields: {
        name: "Enter an event name",
        slug: "Use lowercase letters, numbers and single hyphens",
        capacity: "Capacity must be a whole number",
      },
    });
    expect(mocks.createOrgEvent).not.toHaveBeenCalled();
    expect(mocks.events).not.toHaveBeenCalled();
  });

  it("rejects a create that omits a required field or adds an unknown one", async () => {
    const { name: _name, ...missingName } = FORM;

    expect(await createEventAction(missingName)).toMatchObject({ success: false, code: "VALIDATION" });
    expect(await createEventAction({ ...FORM, status: "published" } as never)).toMatchObject({
      success: false,
      code: "VALIDATION",
    });
    expect(mocks.createOrgEvent).not.toHaveBeenCalled();
  });

  it("passes the writer's field errors through, so the form can show them in place", async () => {
    mocks.createOrgEvent.mockRejectedValue(
      new ValidationError("Use a valid IANA timezone", { timezone: "Use a valid IANA timezone" }),
    );

    const result = await createEventAction({ ...FORM, timezone: "Mars/Olympus" });

    expect(result).toMatchObject({
      success: false,
      code: "VALIDATION",
      fields: { timezone: "Use a valid IANA timezone" },
    });
    expect(mocks.events).not.toHaveBeenCalled();
  });

  it("refuses a scoped finance admin before validating or writing", async () => {
    mocks.requireAdminContext.mockResolvedValue({ ...ADMIN, role: "member" });

    const result = await createEventAction(FORM);

    expect(result).toMatchObject({ success: false, code: "FORBIDDEN" });
    expect(mocks.createOrgEvent).not.toHaveBeenCalled();
  });

  it("sends only the submitted fields as the update patch", async () => {
    const { slug: _slug, startDate: _start, endDate: _end, timezone: _tz, ...unlocked } = FORM;

    const result = await updateEventAction(EVENT_ID, { ...unlocked, description: "Bring water" });

    expect(result).toEqual({ success: true, data: { id: EVENT_ID, status: "published" } });
    expect(mocks.updateOrgEvent).toHaveBeenCalledWith(WRITE_CONTEXT, EVENT_ID, {
      name: "Regional Burn",
      description: "Bring water",
      location: "Texas",
      registrationMode: "approval",
      capacity: 120,
    });
    expect(mocks.events).toHaveBeenCalledTimes(1);
  });

  it("treats a malformed event id as not found without querying", async () => {
    const result = await updateEventAction("not-a-uuid", { name: "x" });

    expect(result).toMatchObject({ success: false, code: "NOT_FOUND" });
    expect(mocks.updateOrgEvent).not.toHaveBeenCalled();
  });

  it("reports another org's event as not found", async () => {
    mocks.updateOrgEvent.mockRejectedValue(new NotFoundError("Event", EVENT_ID));

    const result = await updateEventAction(EVENT_ID, { name: "Taken over" });

    expect(result).toMatchObject({ success: false, code: "NOT_FOUND" });
    expect(mocks.events).not.toHaveBeenCalled();
  });

  it("publishes and archives through the lifecycle writers", async () => {
    expect(await publishEventAction(EVENT_ID)).toEqual({ success: true, data: { id: EVENT_ID, status: "published" } });
    expect(await archiveEventAction(EVENT_ID)).toEqual({ success: true, data: { id: EVENT_ID, status: "archived" } });

    expect(mocks.publishOrgEvent).toHaveBeenCalledWith(WRITE_CONTEXT, EVENT_ID);
    expect(mocks.archiveOrgEvent).toHaveBeenCalledWith(WRITE_CONTEXT, EVENT_ID);
    expect(mocks.events).toHaveBeenCalledTimes(2);
  });

  it("returns a disallowed transition as a conflict and leaves caches alone", async () => {
    mocks.publishOrgEvent.mockRejectedValue(new ConflictError("A archived event cannot be published."));

    const result = await publishEventAction(EVENT_ID);

    expect(result).toEqual({ success: false, code: "CONFLICT", error: "A archived event cannot be published." });
    expect(mocks.events).not.toHaveBeenCalled();
  });

  it("returns the refusal to archive an imported year's event as a conflict (playa-0i3qp.11.5.13)", async () => {
    mocks.archiveOrgEvent.mockRejectedValue(new ConflictError(unverifiedImportedYearMessage(2026)));

    const result = await archiveEventAction(EVENT_ID);

    expect(result).toEqual({ success: false, code: "CONFLICT", error: unverifiedImportedYearMessage(2026) });
    expect(mocks.events).not.toHaveBeenCalled();
  });

  it("refuses lifecycle changes from a scoped admin", async () => {
    mocks.requireAdminContext.mockResolvedValue({ ...ADMIN, role: "member" });

    expect(await archiveEventAction(EVENT_ID)).toMatchObject({ success: false, code: "FORBIDDEN" });
    expect(mocks.archiveOrgEvent).not.toHaveBeenCalled();
  });
});
