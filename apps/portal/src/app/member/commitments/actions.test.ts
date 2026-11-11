import { EventReadOnlyError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * saveMemberCommitments re-authorizes the token the page bound (ADR-129) through the real
 * resolveRenderedEventScope and writes through saveMemberCommitmentValues (playa-0i3qp.11.48,
 * .11.50). The year is the one the form rendered: the annual year while it is still the configured
 * camp year, the event's comparison year on an event. The server clock and the request's event
 * selection are never read. Validation, locks and refusals live in the helper
 * (save-member-commitments.test.ts).
 */

const h = vi.hoisted(() => ({
  save: vi.fn(),
  activeYear: vi.fn(),
  yearScope: vi.fn(),
  resolveEvent: vi.fn(),
  eventRow: vi.fn(),
  comparisonYear: vi.fn(),
  requestSelection: vi.fn(),
  invalidatePayDues: vi.fn(),
  invalidateCommitments: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: vi.fn().mockResolvedValue({
    orgId: "org-1",
    profileId: "member-1",
    userId: "member-1",
    role: "member",
    email: "member@test.com",
  }),
}));
// The real resolveRenderedEventScope and the real member access matrix (assertEventAccess) run;
// only the event and participation rows are mocked (`h.eventRow`). Selection and the refusal
// explanation both go through that one access resolution, as in portal-auth.
vi.mock("@playa-os/portal-auth", async () => {
  const { assertEventAccess } = await vi.importActual<typeof import("@playa-os/portal-auth/event-access")>(
    "@playa-os/portal-auth/event-access",
  );
  type Actor = Parameters<typeof assertEventAccess>[0];
  type Operation = Parameters<typeof assertEventAccess>[3];
  const access = async (actor: Actor, selection: { eventId: string }, operation: Operation) => {
    const row = h.eventRow(selection.eventId);
    if (!row) return { status: "missing" as const };
    try {
      assertEventAccess(actor, row, row.participation, operation);
      return { status: "allowed" as const, event: row };
    } catch {
      return { status: "denied" as const, eventStatus: row.status };
    }
  };
  return {
    resolveEventContextAccess: access,
    resolveEventContextSelection: async (actor: Actor, selection: { eventId: string }, operation: Operation) => {
      h.resolveEvent(actor, selection, operation);
      const result = await access(actor, selection, operation);
      return result.status === "allowed" ? result.event : undefined;
    },
  };
});
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({ getActiveYear: h.activeYear }));
vi.mock("@playa-os/portal-data/org/event-scope", () => ({
  MIN_EVENT_SCOPE_YEAR: 2000,
  MAX_EVENT_SCOPE_YEAR: 2100,
  resolveEventScope: h.yearScope,
}));
vi.mock("@playa-os/portal-data/commitments/save-member-commitments", () => ({
  NOT_TAKING_PART: "You are not taking part in this event",
  saveMemberCommitmentValues: h.save,
}));
vi.mock("@playa-os/portal-data/members/event-requirement-status", () => ({
  loadEventComparisonYear: h.comparisonYear,
}));
vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: { memberPayDues: h.invalidatePayDues, memberCommitments: h.invalidateCommitments },
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: h.logError }));
// The request's event selection (another tab's choice) must never decide a save's scope.
vi.mock("@/lib/request-event-context", () => ({
  MEMBER_EVENT_OPTIONS: { allowEvent: () => true },
  readRequestEventSelection: h.requestSelection,
}));

const commitmentActions = await import("./actions");
const { saveMemberCommitments } = commitmentActions;
const { SAVE_COMMITMENTS_FAILED, STALE_COMMITMENTS_SCOPE } = await import("./save-commitments-messages");

const EVENT = { id: "event-a", status: "published", startDate: "2027-08-25" };
const PARTICIPATING = { profileId: "member-1", status: "confirmed" };
/** Event A's row and the member's visible participation in it (null: declined or none). */
function eventA(overrides: { status?: string; participation?: typeof PARTICIPATING | null } = {}) {
  return { ...EVENT, orgId: "org-1", participation: PARTICIPATING, ...overrides };
}
const VALUES = { "commitment-int": 5 };
/** The page binds `eventScopeToken(scope)`: the rendered camp year. */
const ANNUAL = "annual:2026";

beforeEach(() => {
  for (const mock of Object.values(h)) mock.mockReset();
  h.save.mockResolvedValue(undefined);
  h.activeYear.mockResolvedValue({ year: 2026 });
  h.yearScope.mockResolvedValue({ status: "annual", year: 2026 });
  h.eventRow.mockImplementation((eventId: string) => (eventId === EVENT.id ? eventA() : undefined));
  h.comparisonYear.mockResolvedValue(2027);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("saveMemberCommitments (playa-0i3qp.11.48, .11.50)", () => {
  it("saves annual values in the configured camp year, not the clock's", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2031-01-15T12:00:00Z"));

    await expect(saveMemberCommitments(ANNUAL, VALUES)).resolves.toEqual({ success: true });

    expect(h.save).toHaveBeenCalledWith("org-1", "member-1", { year: 2026 }, VALUES);
    expect(h.invalidatePayDues).toHaveBeenCalledTimes(1);
    expect(h.invalidateCommitments).toHaveBeenCalledTimes(1);
  });

  it("saves event values in that event's comparison year", async () => {
    await expect(saveMemberCommitments("event-a", VALUES)).resolves.toEqual({ success: true });

    expect(h.comparisonYear).toHaveBeenCalledWith("org-1", "event-a", "2027-08-25");
    expect(h.save).toHaveBeenCalledWith("org-1", "member-1", { year: 2027, eventId: "event-a" }, VALUES);
    expect(h.activeYear).not.toHaveBeenCalled();
  });

  it("writes to the scope the form was rendered for, even when another tab now selects another event", async () => {
    h.requestSelection.mockResolvedValue({ status: "selected", event: { id: "event-B", status: "published" } });

    await expect(saveMemberCommitments("event-a", VALUES)).resolves.toEqual({ success: true });

    expect(h.resolveEvent).toHaveBeenCalledWith(
      { orgId: "org-1", profileId: "member-1", role: "member" },
      { eventId: "event-a", source: "url" },
      "read_member_event",
    );
    expect(h.requestSelection).not.toHaveBeenCalled();
    expect(h.save).toHaveBeenCalledWith("org-1", "member-1", expect.objectContaining({ eventId: "event-a" }), VALUES);
  });

  it("keeps an annual form valid after another tab picks an event", async () => {
    h.requestSelection.mockResolvedValue({ status: "selected", event: { id: "event-B", status: "published" } });

    await expect(saveMemberCommitments(ANNUAL, VALUES)).resolves.toEqual({ success: true });

    expect(h.requestSelection).not.toHaveBeenCalled();
    expect(h.save).toHaveBeenCalledWith("org-1", "member-1", { year: 2026 }, VALUES);
  });

  it.each([
    ["the camp year changed after render", () => h.activeYear.mockResolvedValue({ year: 2027 })],
    ["the camp year was unset", () => h.activeYear.mockResolvedValue(null)],
    ["the year now has an event", () => h.yearScope.mockResolvedValue({ status: "event", event: EVENT })],
    ["the token is the legacy bare annual", () => undefined],
  ])("refuses an annual save when %s, writing nothing and logging nothing", async (label, arrange) => {
    arrange();
    const token = label.includes("legacy") ? "annual" : ANNUAL;

    await expect(saveMemberCommitments(token, VALUES)).resolves.toEqual({
      success: false,
      error: STALE_COMMITMENTS_SCOPE,
    });
    expect(h.save).not.toHaveBeenCalled();
    expect(h.logError).not.toHaveBeenCalled();
  });

  it.each([
    ["an event no longer in the organization", () => undefined],
    ["an event moved back to draft", () => eventA({ status: "draft" })],
  ])("refuses %s as stale, writing nothing and logging nothing", async (_label, row) => {
    h.eventRow.mockImplementation(row);

    await expect(saveMemberCommitments("event-a", VALUES)).resolves.toEqual({
      success: false,
      error: STALE_COMMITMENTS_SCOPE,
    });
    expect(h.save).not.toHaveBeenCalled();
    expect(h.logError).not.toHaveBeenCalled();
  });

  // A server action argument is client input: a non-string scope is stale, not a TypeError (#2354 review).
  it.each([
    ["a number", 42],
    ["undefined", undefined],
  ])("refuses %s as the scope as stale, writing nothing and logging nothing", async (_label, scope) => {
    await expect(saveMemberCommitments(scope as unknown as string, VALUES)).resolves.toEqual({
      success: false,
      error: STALE_COMMITMENTS_SCOPE,
    });
    expect(h.save).not.toHaveBeenCalled();
    expect(h.logError).not.toHaveBeenCalled();
  });

  // Member access refuses these before the writer runs; the form still says why (#2354 review).
  it.each([
    ["an archived event as read-only", () => eventA({ status: "archived" }), new EventReadOnlyError("event-a").message],
    [
      "a declined or missing participation as not taking part",
      () => eventA({ participation: null }),
      "You are not taking part in this event",
    ],
  ])("refuses %s, writing nothing and logging nothing", async (_label, row, message) => {
    h.eventRow.mockImplementation(row);

    await expect(saveMemberCommitments("event-a", VALUES)).resolves.toEqual({ success: false, error: message });
    expect(h.save).not.toHaveBeenCalled();
    expect(h.logError).not.toHaveBeenCalled();
  });

  it("refuses an event with no year to compare, writing nothing", async () => {
    h.comparisonYear.mockResolvedValue(null);

    await expect(saveMemberCommitments("event-a", VALUES)).resolves.toEqual({
      success: false,
      error: STALE_COMMITMENTS_SCOPE,
    });
    expect(h.save).not.toHaveBeenCalled();
  });

  it.each([
    [
      "a non-participant",
      new ValidationError("You are not taking part in this event"),
      "You are not taking part in this event",
    ],
    [
      "an invalid value",
      new ValidationError("Value for commitment c must be >= 1."),
      "Value for commitment c must be >= 1.",
    ],
    ["an archived event", new EventReadOnlyError("event-a"), new EventReadOnlyError("event-a").message],
    ["an event deleted after the scope resolved", new NotFoundError("Event", "event-a"), STALE_COMMITMENTS_SCOPE],
  ])("returns %s as the form's error, unlogged and uncached", async (_label, error, message) => {
    h.save.mockRejectedValue(error);

    await expect(saveMemberCommitments("event-a", VALUES)).resolves.toEqual({ success: false, error: message });
    expect(h.logError).not.toHaveBeenCalled();
    expect(h.invalidatePayDues).not.toHaveBeenCalled();
    expect(h.invalidateCommitments).not.toHaveBeenCalled();
  });

  it("logs an unexpected write failure and returns the generic error", async () => {
    const failure = new Error("connection refused");
    h.save.mockRejectedValue(failure);

    await expect(saveMemberCommitments(ANNUAL, VALUES)).resolves.toEqual({
      success: false,
      error: SAVE_COMMITMENTS_FAILED,
    });
    expect(h.logError).toHaveBeenCalledWith(failure, { action: "saveMemberCommitments" });
  });

  it("logs a scope lookup failure and returns the generic error, writing nothing", async () => {
    const failure = new Error("db down");
    h.activeYear.mockRejectedValue(failure);

    await expect(saveMemberCommitments(ANNUAL, VALUES)).resolves.toEqual({
      success: false,
      error: SAVE_COMMITMENTS_FAILED,
    });
    expect(h.logError).toHaveBeenCalledWith(failure, { action: "saveMemberCommitments" });
    expect(h.save).not.toHaveBeenCalled();
  });
});

describe('commitments "use server" module surface', () => {
  it("exports only the authenticated save action, not the org/member-keyed loader", () => {
    // Every export of a "use server" file is a callable Server Action, so a loader taking
    // caller-supplied org and member ids must live in the server-only ./queries module.
    expect(Object.keys(commitmentActions).sort()).toEqual(["saveMemberCommitments"]);
    expect("getMemberCommitmentValues" in commitmentActions).toBe(false);
  });
});
