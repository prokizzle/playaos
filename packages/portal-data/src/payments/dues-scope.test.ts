import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  select: vi.fn(),
  execute: vi.fn(),
  resolveEventScope: vi.fn(),
  getActiveYear: vi.fn(),
  logInfo: vi.fn(),
  findMainEvents: vi.fn(),
  resolveYearOnlyEvent: vi.fn(),
}));
vi.mock("../participation/mirror", () => ({ findMainEvents: m.findMainEvents }));
vi.mock("@playa-os/db", () => ({ resolveYearOnlyEvent: m.resolveYearOnlyEvent }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logInfo: m.logInfo }));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { select: m.select, execute: m.execute } }));
vi.mock("../org/event-scope", () => ({ resolveEventScope: m.resolveEventScope }));
vi.mock("../queries/active-year", () => ({ getActiveYear: m.getActiveYear }));

const {
  DuesEventRequiredError,
  getActiveYearDuesBalance,
  getMemberDuesBalance,
  isDuesPaid,
  mayChangeProfileLifecycle,
  profileLifecycleSkipReason,
  resolveDuesScope,
} = await import("./dues-scope");

const dialect = new PgDialect();
const EVENT = { id: "event-1", name: "2026", slug: "2026", status: "active", startDate: "2026-08-30", endDate: null };

function eventQuery(rows: unknown[]) {
  const c = {
    from: vi.fn(),
    where: vi.fn(),
    limit: vi.fn().mockResolvedValue(rows),
  };
  c.from.mockReturnValue(c);
  c.where.mockReturnValue(c);
  return c;
}

beforeEach(() => vi.resetAllMocks());

describe("resolveDuesScope", () => {
  it("reads the event ledger when the year maps to one event", async () => {
    m.resolveEventScope.mockResolvedValue({ status: "event", event: EVENT });
    await expect(resolveDuesScope("org", 2026)).resolves.toEqual({ year: 2026, eventId: "event-1" });
    expect(m.resolveEventScope).toHaveBeenCalledWith({ orgId: "org", year: 2026 });
  });

  it("reads the annual ledger when the year has no event", async () => {
    m.resolveEventScope.mockResolvedValue({ status: "annual", year: 2024 });
    await expect(resolveDuesScope("org", 2024)).resolves.toEqual({ year: 2024 });
  });

  it("refuses to guess when the year has several events", async () => {
    m.resolveEventScope.mockResolvedValue({
      status: "event_required",
      year: 2026,
      candidates: [EVENT, { ...EVENT, id: "event-2" }],
    });
    const error = await resolveDuesScope("org", 2026).catch((err: unknown) => err);
    expect(error).toBeInstanceOf(DuesEventRequiredError);
    expect(error).toMatchObject({ year: 2026, candidateEventIds: ["event-1", "event-2"] });
  });

  it("rejects a year the resolver cannot place", async () => {
    m.resolveEventScope.mockResolvedValue({ status: "invalid_year", year: 1 });
    await expect(resolveDuesScope("org", 1)).rejects.toThrow("Cannot resolve dues for year 1 (invalid_year)");
  });
});

describe("getMemberDuesBalance", () => {
  it("reads the member's row from the event view, scoped to org, event and member", async () => {
    const q = eventQuery([{ paymentStatus: "paid", amountOwed: "300", amountPaid: "300", balance: null }]);
    m.select.mockReturnValue(q);

    const balance = await getMemberDuesBalance("org", "user-1", { year: 2026, eventId: "event-1" });

    expect(balance).toEqual({
      year: 2026,
      eventId: "event-1",
      paymentStatus: "paid",
      amountOwed: "300",
      amountPaid: "300",
      balance: "0",
    });
    const where = dialect.sqlToQuery(q.where.mock.calls[0][0]);
    expect(where.sql).toContain('"event_user_payment_status"."event_id"');
    expect(where.params).toEqual(["org", "event-1", "user-1"]);
    expect(m.execute).not.toHaveBeenCalled();
  });

  it("returns undefined for a member who is not a participant of the event", async () => {
    m.select.mockReturnValue(eventQuery([]));
    await expect(getMemberDuesBalance("org", "user-1", { year: 2026, eventId: "event-1" })).resolves.toBeUndefined();
  });

  it("reads the annual ledger functions for the year on the annual path", async () => {
    m.execute.mockResolvedValue([{ amountOwed: "200", amountPaid: "50", balance: "150", paymentStatus: "partial" }]);

    const balance = await getMemberDuesBalance("org", "user-1", { year: 2024 });

    expect(balance).toEqual({
      year: 2024,
      eventId: null,
      amountOwed: "200",
      amountPaid: "50",
      balance: "150",
      paymentStatus: "partial",
    });
    const query = dialect.sqlToQuery(m.execute.mock.calls[0][0]);
    expect(query.sql).toContain("public.get_payment_status(p.id,");
    expect(query.params).toEqual([2024, 2024, 2024, "org", "user-1"]);
    expect(m.select).not.toHaveBeenCalled();
  });

  it("uses the caller's transaction when one is passed", async () => {
    const tx = { execute: vi.fn().mockResolvedValue([]), select: vi.fn() };
    await expect(getMemberDuesBalance("org", "user-1", { year: 2024 }, tx as never)).resolves.toBeUndefined();
    expect(tx.execute).toHaveBeenCalledOnce();
    expect(m.execute).not.toHaveBeenCalled();
  });
});

describe("getActiveYearDuesBalance", () => {
  it("returns undefined when the org has no active camp year", async () => {
    m.getActiveYear.mockResolvedValue(null);
    await expect(getActiveYearDuesBalance("org", "user-1")).resolves.toBeUndefined();
    expect(m.resolveEventScope).not.toHaveBeenCalled();
  });

  it("reads the active year's ledger", async () => {
    m.getActiveYear.mockResolvedValue({ year: 2026 });
    m.resolveEventScope.mockResolvedValue({ status: "event", event: EVENT });
    m.select.mockReturnValue(
      eventQuery([{ paymentStatus: "unpaid", amountOwed: "300", amountPaid: "0", balance: "300" }]),
    );

    await expect(getActiveYearDuesBalance("org", "user-1")).resolves.toMatchObject({
      eventId: "event-1",
      paymentStatus: "unpaid",
    });
  });
});

describe("isDuesPaid", () => {
  it("is true only for a paid balance", async () => {
    const tx = { execute: vi.fn(), select: vi.fn() };
    tx.select.mockReturnValueOnce(eventQuery([{ paymentStatus: "paid", balance: "0" }]));
    tx.select.mockReturnValueOnce(eventQuery([{ paymentStatus: "partial", balance: "10" }]));
    tx.select.mockReturnValueOnce(eventQuery([]));
    const scope = { year: 2026, eventId: "event-1" };

    await expect(isDuesPaid(tx as never, "org", "user-1", scope)).resolves.toBe(true);
    await expect(isDuesPaid(tx as never, "org", "user-1", scope)).resolves.toBe(false);
    await expect(isDuesPaid(tx as never, "org", "user-1", scope)).resolves.toBe(false);
  });
});

/** A writer's transaction: a distinct object, so a call made on the global client cannot pass for it. */
const TX = { select: vi.fn(), query: {} } as never;

// playa-0i3qp.11.3.16: profiles.status is org-wide, so only the current ledger may change it.
describe("profileLifecycleSkipReason", () => {
  const MAIN_2026 = { ...EVENT, id: "event-2026" };

  beforeEach(() => m.getActiveYear.mockResolvedValue({ year: 2026 }));

  it("lets the mapped main event apply and skips a side event in the same year", async () => {
    m.findMainEvents.mockResolvedValue(["event-2026"]);
    await expect(profileLifecycleSkipReason("org", { year: 2026, eventId: "event-2026" })).resolves.toBeNull();
    await expect(profileLifecycleSkipReason("org", { year: 2026, eventId: "side-event" })).resolves.toBe(
      "not_current_ledger",
    );
    expect(m.findMainEvents).toHaveBeenCalledWith(expect.anything(), "org", 2026);
    // The mapping decides: the year's other events are never counted.
    expect(m.resolveYearOnlyEvent).not.toHaveBeenCalled();
  });

  it("keeps a 2025 event's or annual ledger's refund or payment ledger-only while 2026 is live", async () => {
    m.findMainEvents.mockResolvedValue(["event-2026"]);
    await expect(profileLifecycleSkipReason("org", { year: 2025, eventId: "event-2025" })).resolves.toBe(
      "not_current_ledger",
    );
    await expect(profileLifecycleSkipReason("org", { year: 2025 })).resolves.toBe("not_current_ledger");
    await expect(profileLifecycleSkipReason("org", { year: 2026 })).resolves.toBe("not_current_ledger");
  });

  it("names no main event when the year has two mappings", async () => {
    m.findMainEvents.mockResolvedValue(["event-2026", "event-b"]);
    await expect(profileLifecycleSkipReason("org", { year: 2026, eventId: "event-2026" })).resolves.toBe(
      "ambiguous_current_event",
    );
  });

  it("lets an unmapped year's only event apply", async () => {
    m.findMainEvents.mockResolvedValue([]);
    m.resolveYearOnlyEvent.mockResolvedValue({ status: "matched", event: MAIN_2026 });
    await expect(profileLifecycleSkipReason("org", { year: 2026, eventId: "event-2026" })).resolves.toBeNull();
    await expect(profileLifecycleSkipReason("org", { year: 2026, eventId: "event-b" })).resolves.toBe(
      "not_current_ledger",
    );
    expect(m.resolveYearOnlyEvent).toHaveBeenCalledWith("org", 2026, expect.anything());
  });

  it("lets the active year's annual ledger apply when the year has no event", async () => {
    m.findMainEvents.mockResolvedValue([]);
    m.resolveYearOnlyEvent.mockResolvedValue({ status: "missing" });
    await expect(profileLifecycleSkipReason("org", { year: 2026 })).resolves.toBeNull();
    await expect(profileLifecycleSkipReason("org", { year: 2025 })).resolves.toBe("not_current_ledger");
    await expect(profileLifecycleSkipReason("org", { year: 2026, eventId: "event-x" })).resolves.toBe(
      "not_current_ledger",
    );
  });

  it("keeps an archived main or only event as the current ledger (archive is read-only, not out of the year)", async () => {
    m.findMainEvents.mockResolvedValue([]);
    m.resolveYearOnlyEvent.mockResolvedValue({ status: "matched", event: { ...MAIN_2026, status: "archived" } });
    await expect(profileLifecycleSkipReason("org", { year: 2026, eventId: "event-2026" })).resolves.toBeNull();
  });

  it("names no main event when an unmapped year has several events", async () => {
    m.findMainEvents.mockResolvedValue([]);
    m.resolveYearOnlyEvent.mockResolvedValue({ status: "ambiguous", candidates: [MAIN_2026, EVENT] });
    await expect(profileLifecycleSkipReason("org", { year: 2026, eventId: "event-2026" })).resolves.toBe(
      "ambiguous_current_event",
    );
  });

  it("changes no status when no camp year is active", async () => {
    m.getActiveYear.mockResolvedValue(null);
    await expect(profileLifecycleSkipReason("org", { year: 2026 })).resolves.toBe("no_active_year");
    expect(m.findMainEvents).not.toHaveBeenCalled();
  });
});

// A reconciliation calls this inside its transaction; a second pooled connection per call can
// exhaust a small pool under concurrent refunds and hang (Copilot, #2306).
describe("lifecycle reads inside a writer's transaction", () => {
  it("run every read on the given transaction and never on the global client", async () => {
    m.getActiveYear.mockResolvedValue({ year: 2026 });
    m.findMainEvents.mockResolvedValue([]);
    m.resolveYearOnlyEvent.mockResolvedValue({ status: "matched", event: { ...EVENT, id: "event-2026" } });

    await expect(
      mayChangeProfileLifecycle(
        TX,
        "org",
        { year: 2026, eventId: "event-2026" },
        {
          action: "recordRefund",
          memberId: "member",
          to: "approved",
        },
      ),
    ).resolves.toBe(true);

    expect(m.getActiveYear).toHaveBeenCalledWith("org", TX);
    expect(m.findMainEvents).toHaveBeenCalledWith(TX, "org", 2026);
    expect(m.resolveYearOnlyEvent).toHaveBeenCalledWith("org", 2026, TX);
    expect(m.select).not.toHaveBeenCalled();
    expect(m.execute).not.toHaveBeenCalled();
  });
});

describe("mayChangeProfileLifecycle", () => {
  const change = { action: "recordRefund", memberId: "member", to: "approved" } as const;

  beforeEach(() => {
    m.getActiveYear.mockResolvedValue({ year: 2026 });
    m.findMainEvents.mockResolvedValue(["event-1"]);
  });

  it("allows the change on the current ledger without logging", async () => {
    await expect(mayChangeProfileLifecycle(TX, "org", { year: 2026, eventId: "event-1" }, change)).resolves.toBe(true);
    expect(m.logInfo).not.toHaveBeenCalled();
  });

  it("refuses the change elsewhere and logs why", async () => {
    await expect(mayChangeProfileLifecycle(TX, "org", { year: 2025, eventId: "event-2025" }, change)).resolves.toBe(
      false,
    );
    expect(m.logInfo).toHaveBeenCalledWith("payment_lifecycle_skipped", {
      action: "recordRefund",
      extra: {
        event: "payment_lifecycle_skipped",
        reason: "not_current_ledger",
        orgId: "org",
        memberId: "member",
        to: "approved",
        year: 2025,
        eventId: "event-2025",
      },
    });
  });
});
