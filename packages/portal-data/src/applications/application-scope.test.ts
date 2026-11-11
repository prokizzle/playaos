import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getActiveYear: vi.fn(), resolveEventScope: vi.fn() }));

// Spied, never stubbed with a year: the resolver must not read one itself.
vi.mock("../settings/camp-year-lifecycle-reads", () => ({ getActiveYear: mocks.getActiveYear }));
vi.mock("../org/event-scope", () => ({ resolveEventScope: mocks.resolveEventScope }));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: {} }));

import { resolveApplicationScope, restrictApplicationScopeForApplicant } from "./application-scope";

const EVENT_ID = "11111111-1111-4111-8111-111111111111";
const event = { id: EVENT_ID, name: "Main", slug: "main", status: "published", startDate: null, endDate: null };

describe("resolveApplicationScope (ADR-132)", () => {
  beforeEach(() => {
    mocks.getActiveYear.mockReset();
    mocks.resolveEventScope.mockReset();
  });

  it("resolves the caller's year and never reads a configured year itself", async () => {
    mocks.resolveEventScope.mockResolvedValue({ status: "annual", year: 2031 });
    await expect(resolveApplicationScope("org-1", { year: 2031 })).resolves.toMatchObject({ year: 2031 });
    expect(mocks.resolveEventScope).toHaveBeenCalledWith({ orgId: "org-1", year: 2031, eventId: undefined });
    expect(mocks.getActiveYear).not.toHaveBeenCalled();
  });

  it("sets the event when the year has one", async () => {
    mocks.resolveEventScope.mockResolvedValue({ status: "event", event });
    await expect(resolveApplicationScope("org-1", { year: 2027 })).resolves.toEqual({
      status: "resolved",
      year: 2027,
      eventId: EVENT_ID,
      eventStatus: "published",
    });
    expect(mocks.resolveEventScope).toHaveBeenCalledWith({ orgId: "org-1", year: 2027, eventId: undefined });
  });

  it("keeps the annual path when the year has no event", async () => {
    mocks.resolveEventScope.mockResolvedValue({ status: "annual", year: 2027 });
    await expect(resolveApplicationScope("org-1", { year: 2027 })).resolves.toEqual({
      status: "resolved",
      year: 2027,
      eventId: null,
      eventStatus: null,
    });
  });

  it("asks for an event when the year has several", async () => {
    mocks.resolveEventScope.mockResolvedValue({ status: "event_required", year: 2027, candidates: [event] });
    await expect(resolveApplicationScope("org-1", { year: 2027 })).resolves.toEqual({
      status: "event_required",
      year: 2027,
      candidates: [event],
    });
  });

  it("passes an explicit event through and rejects a foreign or other-year one", async () => {
    mocks.resolveEventScope.mockResolvedValueOnce({ status: "event_not_found", eventId: EVENT_ID });
    await expect(resolveApplicationScope("org-1", { year: 2027, eventId: EVENT_ID })).resolves.toEqual({
      status: "event_not_found",
      eventId: EVENT_ID,
    });
    expect(mocks.resolveEventScope).toHaveBeenCalledWith({ orgId: "org-1", year: 2027, eventId: EVENT_ID });

    mocks.resolveEventScope.mockResolvedValueOnce({ status: "year_mismatch", eventId: EVENT_ID, year: 2027 });
    await expect(resolveApplicationScope("org-1", { year: 2027, eventId: EVENT_ID })).resolves.toEqual({
      status: "event_not_found",
      eventId: EVENT_ID,
    });
  });
});

describe("restrictApplicationScopeForApplicant (ADR-128)", () => {
  const resolved = (eventStatus: string | null, eventId: string | null = EVENT_ID) =>
    ({ status: "resolved", year: 2027, eventId, eventStatus }) as const;
  const candidate = (id: string, status: string) => ({ ...event, id, status });

  it("passes a published event and the annual path through for reads and writes", () => {
    for (const access of ["read", "write"] as const) {
      expect(restrictApplicationScopeForApplicant(resolved("published"), access)).toEqual(resolved("published"));
      expect(restrictApplicationScopeForApplicant(resolved(null, null), access)).toEqual(resolved(null, null));
    }
  });

  it("answers a draft like a foreign event, for reads and writes", () => {
    for (const access of ["read", "write"] as const) {
      expect(restrictApplicationScopeForApplicant(resolved("draft"), access)).toEqual({
        status: "event_not_found",
        eventId: EVENT_ID,
      });
    }
  });

  it("lets an applicant read an archived event's application but not write it", () => {
    expect(restrictApplicationScopeForApplicant(resolved("archived"), "read")).toEqual(resolved("archived"));
    expect(restrictApplicationScopeForApplicant(resolved("archived"), "write")).toEqual({
      status: "event_read_only",
      eventId: EVENT_ID,
    });
  });

  it("lists only published candidates and keeps event_required even when one remains", () => {
    const required = {
      status: "event_required" as const,
      year: 2027,
      candidates: [candidate("a", "published"), candidate("b", "draft"), candidate("c", "archived")],
    };
    expect(restrictApplicationScopeForApplicant(required, "write")).toEqual({
      ...required,
      candidates: [candidate("a", "published")],
    });
  });

  it("is event_not_found when no published candidate remains", () => {
    const required = {
      status: "event_required" as const,
      year: 2027,
      candidates: [candidate("b", "draft"), candidate("c", "archived")],
    };
    expect(restrictApplicationScopeForApplicant(required, "read")).toEqual({ status: "event_not_found" });
  });
});
