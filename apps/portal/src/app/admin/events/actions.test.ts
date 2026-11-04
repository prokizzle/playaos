import { ForbiddenError } from "@playa-os/portal-infra/errors/errors";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireAdminContext: vi.fn(),
  resolveRenderedAdminEvent: vi.fn(),
  decideEventParticipation: vi.fn(),
  eventParticipation: vi.fn(),
  adminMemberDetail: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: mocks.requireAdminContext }));
vi.mock("@/lib/request-event-context", () => ({ resolveRenderedAdminEvent: mocks.resolveRenderedAdminEvent }));
vi.mock("@playa-os/portal-data/members/event-participation-status", () => ({
  PARTICIPATION_DECISIONS: ["confirmed", "waitlisted", "declined"],
  decideEventParticipation: mocks.decideEventParticipation,
}));
vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: { eventParticipation: mocks.eventParticipation, adminMemberDetail: mocks.adminMemberDetail },
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

import { decideParticipation } from "./actions";

const ADMIN = { orgId: "org-1", profileId: "admin-1", userId: "admin-1", role: "admin", email: "a@x" };
const PARTICIPATION_ID = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.requireAdminContext.mockResolvedValue(ADMIN);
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
