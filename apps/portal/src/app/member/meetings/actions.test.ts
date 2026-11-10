import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { eventScopeFixture } from "@/__tests__/event-scope-fixture";

/**
 * Member meeting RSVPs on the rendered scope (ADR-132, playa-0i3qp.11.2.22). Each action
 * re-authorizes the page's scope token with `mutate_own` (default write access), then confirms the
 * meeting is an active meeting of this org inside that scope before delegating to the shared
 * portal-data RSVP core. An out-of-scope meeting is NotFound with no write; a non-participant gets
 * the core's participant message; an archived or unpublished event token is Forbidden for members
 * (MEMBER_EVENT_OPTIONS drops it before the read-only check).
 */

const TOKEN = "event-a";
const EVENT_A = eventScopeFixture({ id: "event-a", name: "Main Burn" }, 2026);

const h = vi.hoisted(() => ({
  mockRequireOrgContext: vi.fn(),
  mockRequireAdminContext: vi.fn(),
  mockResolveScope: vi.fn(),
  mockSetRsvp: vi.fn(),
  mockCancelRsvp: vi.fn(),
  mockTrack: vi.fn(),
  mockMemberMeetings: vi.fn(),
  mockAdminMeetings: vi.fn(),
  memberEventOptions: { allowEvent: () => true },
  meetingRows: [] as unknown[],
  meetingWheres: [] as unknown[],
}));

function selectChain() {
  const chain = {
    from: vi.fn(() => chain),
    where: vi.fn((condition: unknown) => {
      h.meetingWheres.push(condition);
      return chain;
    }),
    limit: vi.fn(() => Promise.resolve(h.meetingRows)),
  };
  return chain;
}

vi.mock("@playa-os/db/client", () => ({ dbAdmin: { select: () => selectChain() } }));
vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: h.mockRequireOrgContext,
  requireAdminContext: h.mockRequireAdminContext,
}));
vi.mock("@/lib/request-event-scope", () => ({ resolveRenderedEventScope: h.mockResolveScope }));
vi.mock("@/lib/request-event-context", () => ({ MEMBER_EVENT_OPTIONS: h.memberEventOptions }));
vi.mock("@playa-os/portal-data/meetings/rsvp", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@playa-os/portal-data/meetings/rsvp")>()),
  setMeetingRsvp: h.mockSetRsvp,
  cancelMeetingRsvp: h.mockCancelRsvp,
}));
vi.mock("@playa-os/portal-data/analytics", () => ({
  track: h.mockTrack,
  EVENTS: new Proxy({}, { get: (_t, k) => String(k) }),
}));
vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: { memberMeetings: h.mockMemberMeetings, adminMeetings: h.mockAdminMeetings },
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
  logInfo: vi.fn(),
}));

import { MeetingRsvpNotParticipantError } from "@playa-os/portal-data/meetings/rsvp";
import { EventReadOnlyError, ForbiddenError } from "@playa-os/portal-infra/errors";

import { cancelRsvp, rsvpToMeeting } from "./actions";

const ACTOR = { orgId: "org-1", profileId: "member-1", role: "member" };

function renderedMeetingWhere() {
  const where = h.meetingWheres[0];
  if (!where) throw new Error("meetings was never filtered");
  return new PgDialect().sqlToQuery(where as Parameters<PgDialect["sqlToQuery"]>[0]);
}

beforeEach(() => {
  for (const mock of [
    h.mockRequireOrgContext,
    h.mockRequireAdminContext,
    h.mockResolveScope,
    h.mockSetRsvp,
    h.mockCancelRsvp,
    h.mockTrack,
    h.mockMemberMeetings,
    h.mockAdminMeetings,
  ]) {
    mock.mockReset();
  }
  h.meetingRows = [{ id: "m-1" }];
  h.meetingWheres.length = 0;
  h.mockRequireOrgContext.mockResolvedValue(ACTOR);
  h.mockResolveScope.mockResolvedValue(EVENT_A);
  h.mockSetRsvp.mockResolvedValue(true);
  h.mockCancelRsvp.mockResolvedValue(undefined);
  h.mockTrack.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe("rsvpToMeeting", () => {
  it("re-authorizes the token with mutate_own and the member options, then saves through the core", async () => {
    const result = await rsvpToMeeting(TOKEN, "m-1", "o-1");

    expect(result.success).toBe(true);
    expect(h.mockResolveScope).toHaveBeenCalledWith(ACTOR, TOKEN, "mutate_own", {
      ...h.memberEventOptions,
      access: "write",
    });
    expect(h.mockSetRsvp).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: "org-1", profileId: "member-1", meetingId: "m-1", dateOptionId: "o-1" }),
    );
    expect(h.mockMemberMeetings).toHaveBeenCalledOnce();
    expect(h.mockAdminMeetings).toHaveBeenCalledOnce();
    expect(h.mockTrack).toHaveBeenCalledWith("member-1", "MEETING_RSVP_CREATED", {
      meetingId: "m-1",
      dateOptionId: "o-1",
    });
  });

  it("looks the meeting up by id, org, active flag and event A's scope, never event B", async () => {
    await rsvpToMeeting(TOKEN, "m-1", "o-1");

    const { sql, params } = renderedMeetingWhere();
    expect(sql).toContain('"meetings"."id" = $');
    expect(sql).toContain('"meetings"."org_id" = $');
    expect(sql).toContain('"meetings"."is_active" = $');
    expect(sql).toMatch(/"meetings"\."event_id" = \$\d+ or \("meetings"\."event_id" is null and exists \(/);
    expect(sql).toMatch(/lcy\.org_id = \$\d+ and lcy\.event_id = \$\d+ and lcy\.source_year = "meetings"\."year"/);
    expect(params).toEqual(expect.arrayContaining(["m-1", "org-1", "event-a"]));
    expect(params).not.toContain("event-b");
  });

  it("binds the annual token's year with event-less meetings only", async () => {
    h.mockResolveScope.mockResolvedValue({ kind: "annual", year: 2026 });

    await rsvpToMeeting("annual:2026", "m-1", "o-1");

    const { sql, params } = renderedMeetingWhere();
    expect(sql).toContain('("meetings"."event_id" is null and "meetings"."year" = $');
    expect(params).toContain(2026);
  });

  it("reports an out-of-scope meeting as not found and writes nothing", async () => {
    h.meetingRows = [];

    const result = await rsvpToMeeting(TOKEN, "m-of-event-b", "o-1");

    expect(result).toEqual(expect.objectContaining({ success: false, code: "NOT_FOUND", error: "Meeting not found" }));
    expect(h.mockSetRsvp).not.toHaveBeenCalled();
    expect(h.mockMemberMeetings).not.toHaveBeenCalled();
    expect(h.mockTrack).not.toHaveBeenCalled();
  });

  it("gives a non-participant the core's participant message as Forbidden", async () => {
    h.mockSetRsvp.mockRejectedValue(new MeetingRsvpNotParticipantError("m-1"));

    const result = await rsvpToMeeting(TOKEN, "m-1", "o-1");

    expect(result).toEqual(
      expect.objectContaining({
        success: false,
        code: "FORBIDDEN",
        error: "Only participants of this meeting's event can respond to it",
      }),
    );
    expect(h.mockTrack).not.toHaveBeenCalled();
  });

  it("reports a date option the core cannot find as not found", async () => {
    h.mockSetRsvp.mockResolvedValue(false);

    const result = await rsvpToMeeting(TOKEN, "m-1", "o-foreign");

    expect(result).toEqual(
      expect.objectContaining({ success: false, code: "NOT_FOUND", error: "Meeting date option not found" }),
    );
    expect(h.mockMemberMeetings).not.toHaveBeenCalled();
  });

  it("refuses an archived or unpublished event token as Forbidden with no lookup or write", async () => {
    h.mockResolveScope.mockRejectedValue(new ForbiddenError("Event is not available"));

    const result = await rsvpToMeeting("event-archived", "m-1", "o-1");

    expect(result).toEqual(
      expect.objectContaining({ success: false, code: "FORBIDDEN", error: "Event is not available" }),
    );
    expect(h.meetingWheres).toHaveLength(0);
    expect(h.mockSetRsvp).not.toHaveBeenCalled();
  });
});

describe("cancelRsvp", () => {
  it("re-authorizes the token and cancels only an in-scope meeting through the core", async () => {
    const result = await cancelRsvp(TOKEN, "m-1");

    expect(result.success).toBe(true);
    expect(h.mockResolveScope).toHaveBeenCalledWith(ACTOR, TOKEN, "mutate_own", {
      ...h.memberEventOptions,
      access: "write",
    });
    const { params } = renderedMeetingWhere();
    expect(params).toEqual(expect.arrayContaining(["m-1", "org-1", "event-a"]));
    expect(h.mockCancelRsvp).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: "org-1", profileId: "member-1", meetingId: "m-1" }),
    );
    expect(h.mockTrack).toHaveBeenCalledWith("member-1", "MEETING_RSVP_CANCELLED", { meetingId: "m-1" });
  });

  it("does not cancel an RSVP on a meeting outside the scope", async () => {
    h.meetingRows = [];

    const result = await cancelRsvp(TOKEN, "m-of-event-b");

    expect(result).toEqual(expect.objectContaining({ success: false, code: "NOT_FOUND" }));
    expect(h.mockCancelRsvp).not.toHaveBeenCalled();
  });

  it("refuses an archived event token as Forbidden with no cancel", async () => {
    h.mockResolveScope.mockRejectedValue(new ForbiddenError("Event is not available"));

    const result = await cancelRsvp("event-archived", "m-1");

    expect(result).toEqual(expect.objectContaining({ success: false, code: "FORBIDDEN" }));
    expect(h.mockCancelRsvp).not.toHaveBeenCalled();
  });
});

describe("an event archived after the token check (ADR-132, playa-0i3qp.11.2.57)", () => {
  it("returns the writer's EVENT_READ_ONLY refusal for an RSVP and a cancel, and records nothing", async () => {
    h.mockSetRsvp.mockRejectedValue(new EventReadOnlyError("event-a"));
    h.mockCancelRsvp.mockRejectedValue(new EventReadOnlyError("event-a"));

    const saved = await rsvpToMeeting(TOKEN, "m-1", "opt-1");
    const cancelled = await cancelRsvp(TOKEN, "m-1");

    for (const result of [saved, cancelled]) {
      expect(result).toEqual(expect.objectContaining({ success: false, code: "EVENT_READ_ONLY" }));
    }
    expect(h.mockTrack).not.toHaveBeenCalled();
  });
});
