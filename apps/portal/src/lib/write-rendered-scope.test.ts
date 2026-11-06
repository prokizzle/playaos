/** Admin edits write the scope the page rendered, never the cookie or the clock (ADR-132). */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ resolveRendered: vi.fn(), write: vi.fn() }));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { transaction: (fn: (tx: unknown) => unknown) => fn({}) } }));
vi.mock("@playa-os/portal-data/participation/write", () => ({ writeParticipation: m.write }));
vi.mock("./request-event-scope", () => ({ resolveRenderedEventScope: m.resolveRendered }));

const { writeRenderedScopeFields } = await import("./write-rendered-scope");

const actor = { orgId: "org-1", profileId: "admin-1", role: "admin" };
const event = { id: "event-a", name: "A", slug: "a", startDate: "2030-06-01", endDate: null };
const written = {
  annualYear: null,
  event: { status: "written", eventId: "event-a", participationId: "p", created: false },
};

beforeEach(() => {
  m.resolveRendered.mockReset();
  m.write.mockReset().mockResolvedValue(written);
});
afterEach(() => vi.useRealTimers());

describe("writeRenderedScopeFields", () => {
  it("re-authorizes the rendered token and writes only that event, never creating a participation", async () => {
    m.resolveRendered.mockResolvedValue({ kind: "event", event, year: 2030 });
    await writeRenderedScopeFields(actor, "event-a", "member-1", { ticketStatus: "have_ticket" });
    expect(m.resolveRendered).toHaveBeenCalledWith(actor, "event-a", "manage");
    expect(m.write).toHaveBeenCalledWith(
      expect.anything(),
      { orgId: "org-1", profileId: "member-1", scope: { eventId: "event-a" } },
      { ticketStatus: "have_ticket" },
      { create: false },
    );
  });

  it("throws NotFoundError when the member has no participation in the event", async () => {
    m.resolveRendered.mockResolvedValue({ kind: "event", event, year: 2030 });
    m.write.mockResolvedValue({ annualYear: null, event: { status: "skipped", reason: "no_participation" } });
    await expect(writeRenderedScopeFields(actor, "event-a", "member-1", {})).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("writes the rendered annual year, not the clock's", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2034-01-15T12:00:00Z"));
    m.resolveRendered.mockResolvedValue({ kind: "annual", year: 2030 });
    m.write.mockResolvedValue({ annualYear: 2030, event: { status: "skipped", reason: "no_main_event" } });
    await writeRenderedScopeFields(actor, "annual:2030", "member-1", { vehiclePassStatus: "have_pass" });
    expect(m.write).toHaveBeenCalledWith(
      expect.anything(),
      { orgId: "org-1", profileId: "member-1", scope: { year: 2030 } },
      { vehiclePassStatus: "have_pass" },
      { create: false },
    );
  });

  it("propagates a rejected token without writing", async () => {
    m.resolveRendered.mockRejectedValue(new Error("Event is not available"));
    await expect(writeRenderedScopeFields(actor, "event-x", "member-1", {})).rejects.toThrow("Event is not available");
    expect(m.write).not.toHaveBeenCalled();
  });
});
