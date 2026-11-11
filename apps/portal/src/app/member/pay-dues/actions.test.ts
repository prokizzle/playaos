import { EventReadOnlyError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * saveDuesTier re-authorizes the scope the page bound (ADR-129) through the real
 * resolveRenderedEventScope and records the choice through selectMemberDuesTier
 * (playa-0i3qp.11.45). The annual token carries the rendered year, so a camp-year change after
 * render is refused as stale with no write, and another tab picking an event never rejects a valid
 * annual form. The server clock is never read.
 */

const h = vi.hoisted(() => ({
  select: vi.fn(),
  activeYear: vi.fn(),
  resolveYearScope: vi.fn(),
  resolveEvent: vi.fn(),
  comparisonYear: vi.fn(),
  requestSelection: vi.fn(),
  track: vi.fn(),
  invalidate: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: vi.fn().mockResolvedValue({
    orgId: "org-1",
    userId: "profile-1",
    profileId: "profile-1",
    role: "member",
  }),
}));
// The real resolveRenderedEventScope runs; only its data lookups are mocked.
vi.mock("@playa-os/portal-auth", () => ({ resolveEventContextSelection: h.resolveEvent }));
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({ getActiveYear: h.activeYear }));
vi.mock("@playa-os/portal-data/org/event-scope", () => ({
  MIN_EVENT_SCOPE_YEAR: 2000,
  MAX_EVENT_SCOPE_YEAR: 2100,
  resolveEventScope: h.resolveYearScope,
}));
vi.mock("@playa-os/portal-data/dues/select-member-tier", () => ({
  INVALID_TIER: "Invalid tier",
  selectMemberDuesTier: h.select,
}));
vi.mock("@playa-os/portal-data/members/event-requirement-status", () => ({
  loadEventComparisonYear: h.comparisonYear,
}));
vi.mock("@playa-os/portal-data/analytics", () => ({
  EVENTS: { DUES_TIER_SELECTED: "Dues Tier Selected" },
  track: h.track,
}));
vi.mock("@playa-os/portal-infra/cache", () => ({ invalidate: { memberPayDues: h.invalidate } }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: h.logError }));
// The request's event selection (another tab's choice) must never decide a save's scope.
vi.mock("@/lib/request-event-context", () => ({
  MEMBER_EVENT_OPTIONS: { allowEvent: (event: { status: string }) => event.status === "published" },
  readRequestEventSelection: h.requestSelection,
}));

const { saveDuesTier } = await import("./actions");
const { SAVE_FAILED, STALE_DUES_SCOPE, TIER_UNAVAILABLE } = await import("./save-dues-tier-messages");

const EVENT = { id: "event-a", status: "published", startDate: "2027-08-25" };

beforeEach(() => {
  for (const mock of Object.values(h)) mock.mockReset();
  h.select.mockResolvedValue({ feeTierId: "tier-1", name: "base_dues", displayName: null, amount: 300 });
  h.activeYear.mockResolvedValue({ year: 2026 });
  h.resolveYearScope.mockResolvedValue({ status: "annual", year: 2026 });
  // Only event-a exists: a bare "annual" reaches the event path and finds nothing (the legacy token).
  h.resolveEvent.mockImplementation(async (_actor: unknown, selection: { eventId: string }) =>
    selection.eventId === EVENT.id ? EVENT : undefined,
  );
  h.comparisonYear.mockResolvedValue(2027);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("saveDuesTier (playa-0i3qp.11.45)", () => {
  it("chooses an annual tier in the rendered camp year, not the clock's", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2031-01-15T12:00:00Z"));

    await expect(saveDuesTier("annual:2026", "base")).resolves.toEqual({ success: true });

    expect(h.select).toHaveBeenCalledWith("org-1", "profile-1", { year: 2026 }, "base");
    expect(h.invalidate).toHaveBeenCalledTimes(1);
    expect(h.track).toHaveBeenCalledWith("profile-1", "Dues Tier Selected", { tier: "base" });
  });

  it("keeps an annual form valid after another tab picks an event", async () => {
    h.requestSelection.mockResolvedValue({ status: "selected", event: EVENT });

    await expect(saveDuesTier("annual:2026", "base")).resolves.toEqual({ success: true });

    expect(h.requestSelection).not.toHaveBeenCalled();
    expect(h.select).toHaveBeenCalledWith("org-1", "profile-1", { year: 2026 }, "base");
  });

  it("refuses an annual form whose camp year changed after render, writing nothing", async () => {
    h.activeYear.mockResolvedValue({ year: 2027 });

    await expect(saveDuesTier("annual:2026", "base")).resolves.toEqual({ error: STALE_DUES_SCOPE });
    expect(h.select).not.toHaveBeenCalled();
    expect(h.logError).not.toHaveBeenCalled();
  });

  it.each([
    ["the camp year was unset", () => h.activeYear.mockResolvedValue(null)],
    ["the year now has an event", () => h.resolveYearScope.mockResolvedValue({ status: "event", event: EVENT })],
  ])("refuses an annual form when %s, writing nothing", async (_label, arrange) => {
    arrange();

    await expect(saveDuesTier("annual:2026", "base")).resolves.toEqual({ error: STALE_DUES_SCOPE });
    expect(h.select).not.toHaveBeenCalled();
  });

  it.each(["annual", "annual:26", "", "annual:1999"])(
    "refuses the malformed token %j, writing nothing",
    async (token) => {
      await expect(saveDuesTier(token, "base")).resolves.toEqual({ error: STALE_DUES_SCOPE });
      expect(h.select).not.toHaveBeenCalled();
    },
  );

  it("chooses an event tier in that event's comparison year", async () => {
    await expect(saveDuesTier("event-a", "supporter")).resolves.toEqual({ success: true });

    expect(h.resolveEvent).toHaveBeenCalledWith(
      { orgId: "org-1", profileId: "profile-1", role: "member" },
      { eventId: "event-a", source: "url" },
      "read_member_event",
    );
    expect(h.comparisonYear).toHaveBeenCalledWith("org-1", "event-a", "2027-08-25");
    expect(h.select).toHaveBeenCalledWith("org-1", "profile-1", { year: 2027, eventId: "event-a" }, "supporter");
    expect(h.requestSelection).not.toHaveBeenCalled();
  });

  it.each([
    ["one the member can no longer use", undefined],
    ["an unpublished one", { ...EVENT, status: "draft" }],
  ])("refuses an event that is %s, writing nothing", async (_label, event) => {
    h.resolveEvent.mockResolvedValue(event);

    await expect(saveDuesTier("event-a", "base")).resolves.toEqual({ error: STALE_DUES_SCOPE });
    expect(h.select).not.toHaveBeenCalled();
    expect(h.logError).not.toHaveBeenCalled();
  });

  it("refuses an event with no year to compare, writing nothing", async () => {
    h.comparisonYear.mockResolvedValue(null);

    await expect(saveDuesTier("event-a", "base")).resolves.toEqual({ error: STALE_DUES_SCOPE });
    expect(h.select).not.toHaveBeenCalled();
  });

  it("keeps the member-facing text for an unknown tier", async () => {
    h.select.mockRejectedValue(new ValidationError("Invalid tier"));

    await expect(saveDuesTier("annual:2026", "platinum" as never)).resolves.toEqual({ error: TIER_UNAVAILABLE });
    expect(h.invalidate).not.toHaveBeenCalled();
  });

  it.each([
    [
      "a non-participant",
      new ValidationError("You are not taking part in this event"),
      "You are not taking part in this event",
    ],
    [
      "an ineligible tier",
      new ValidationError("Requires the build week commitment"),
      "Requires the build week commitment",
    ],
    ["an archived event", new EventReadOnlyError(), new EventReadOnlyError().message],
    ["an event deleted after the scope resolved", new NotFoundError("Event", "event-a"), STALE_DUES_SCOPE],
  ])("returns %s as the form's error, not a throw", async (_label, error, message) => {
    h.select.mockRejectedValue(error);

    await expect(saveDuesTier("event-a", "base")).resolves.toEqual({ error: message });
    expect(h.logError).not.toHaveBeenCalled();
    expect(h.invalidate).not.toHaveBeenCalled();
  });

  it("logs an unexpected failure and returns a generic error", async () => {
    const failure = new Error("connection reset");
    h.select.mockRejectedValue(failure);

    await expect(saveDuesTier("annual:2026", "base")).resolves.toEqual({ error: SAVE_FAILED });
    expect(h.logError).toHaveBeenCalledWith(failure, { action: "saveDuesTier" });
  });

  it("logs a scope lookup failure and returns the stale-scope error", async () => {
    const failure = new Error("db down");
    h.activeYear.mockRejectedValue(failure);

    await expect(saveDuesTier("annual:2026", "base")).resolves.toEqual({ error: STALE_DUES_SCOPE });
    expect(h.logError).toHaveBeenCalledWith(failure, { action: "saveDuesTier:scope" });
    expect(h.select).not.toHaveBeenCalled();
  });
});
