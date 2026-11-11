import { beforeEach, describe, expect, it, vi } from "vitest";

import { AMBIGUOUS_YEAR, ANNUAL_YEAR, EVENT, MATCHED_YEAR, mockEventScope } from "./__fixtures__/event-scope";

const m = vi.hoisted(() => ({
  getDuesStatus: vi.fn(),
  getAnnualPaymentStatus: vi.fn(),
  getActiveYear: vi.fn(),
  resolveEventScope: vi.fn(),
  listEventDuesStatus: vi.fn(),
}));
vi.mock("@playa-os/db", () => ({
  getDuesStatus: m.getDuesStatus,
  getAnnualPaymentStatus: m.getAnnualPaymentStatus,
}));
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({ getActiveYear: m.getActiveYear }));
vi.mock("@playa-os/portal-data/org/event-scope", () => ({
  MIN_EVENT_SCOPE_YEAR: 2000,
  MAX_EVENT_SCOPE_YEAR: 2100,
  resolveEventScope: m.resolveEventScope,
  getEventCampYear: vi.fn(),
}));
vi.mock("@playa-os/portal-data/payments/event-dues-status", () => ({
  listEventDuesStatus: m.listEventDuesStatus,
}));

const { readActiveDuesStatus, readAnnualDuesStatus, resolveActiveDuesScope } = await import("./annual-dues-status");
const { EventScopeError } = await import("./event-scope");

const STATUS = { paymentStatus: "paid", amountOwed: "300", amountPaid: "300", balance: "0" };

beforeEach(() => {
  vi.resetAllMocks();
  m.resolveEventScope.mockImplementation(mockEventScope);
});

describe("resolveActiveDuesScope", () => {
  it("resolves the active year to its one event, with the year", async () => {
    m.getActiveYear.mockResolvedValue({ year: MATCHED_YEAR });
    await expect(resolveActiveDuesScope("org")).resolves.toMatchObject({
      kind: "event",
      event: { id: EVENT.id },
      year: MATCHED_YEAR,
    });
  });

  it("resolves an active year with no event to the annual ledger", async () => {
    m.getActiveYear.mockResolvedValue({ year: ANNUAL_YEAR });
    await expect(resolveActiveDuesScope("org")).resolves.toEqual({ kind: "annual", year: ANNUAL_YEAR });
  });

  it("is undefined when no camp year is active", async () => {
    m.getActiveYear.mockResolvedValue(null);
    await expect(resolveActiveDuesScope("org")).resolves.toBeUndefined();
    expect(m.resolveEventScope).not.toHaveBeenCalled();
  });

  it("throws EventScopeError EVENT_REQUIRED when the active year has several events", async () => {
    m.getActiveYear.mockResolvedValue({ year: AMBIGUOUS_YEAR });
    const error = await resolveActiveDuesScope("org").catch((err: unknown) => err);
    expect(error).toBeInstanceOf(EventScopeError);
    expect(error).toMatchObject({ code: "EVENT_REQUIRED" });
  });
});

describe("readActiveDuesStatus", () => {
  it("reads the event ledger for an event scope and stamps the year", async () => {
    m.listEventDuesStatus.mockResolvedValue([{ userId: "u1", eventId: EVENT.id, ...STATUS }]);
    const scope = { kind: "event" as const, event: { ...EVENT }, year: MATCHED_YEAR };

    await expect(readActiveDuesStatus("org", scope, "u1")).resolves.toEqual([
      { userId: "u1", eventId: EVENT.id, year: MATCHED_YEAR, ...STATUS },
    ]);
    expect(m.listEventDuesStatus).toHaveBeenCalledWith("org", EVENT.id, { userId: "u1" });
    expect(m.getDuesStatus).not.toHaveBeenCalled();
  });

  it("reads the annual view for an annual or missing scope", async () => {
    m.getDuesStatus.mockResolvedValue([]);
    await readActiveDuesStatus("org", { kind: "annual", year: ANNUAL_YEAR }, undefined);
    await readActiveDuesStatus("org", undefined, "u1");
    expect(m.getDuesStatus).toHaveBeenNthCalledWith(1, "org", { userId: undefined });
    expect(m.getDuesStatus).toHaveBeenNthCalledWith(2, "org", { userId: "u1" });
    expect(m.listEventDuesStatus).not.toHaveBeenCalled();
  });
});

describe("readAnnualDuesStatus", () => {
  it("evaluates the annual ledger functions for that year", async () => {
    m.getAnnualPaymentStatus.mockResolvedValue([
      { userId: "u1", ...STATUS },
      { userId: "u2", ...STATUS },
    ]);

    await expect(readAnnualDuesStatus("org", { userId: "u2", year: 2024 })).resolves.toEqual([
      { userId: "u2", year: 2024, ...STATUS },
    ]);
    expect(m.getActiveYear).not.toHaveBeenCalled();
  });
});
