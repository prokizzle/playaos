import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  select: vi.fn(),
  execute: vi.fn(),
  resolveEventScope: vi.fn(),
  getActiveYear: vi.fn(),
  logInfo: vi.fn(),
  resolveYearOnlyEvent: vi.fn(),
}));
vi.mock("@playa-os/db", () => ({ resolveYearOnlyEvent: m.resolveYearOnlyEvent }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logInfo: m.logInfo }));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { select: m.select, execute: m.execute } }));
vi.mock("../org/event-scope", () => ({ resolveEventScope: m.resolveEventScope }));
vi.mock("../queries/active-year", () => ({ getActiveYear: m.getActiveYear }));

const {
  DuesEventRequiredError,
  getActiveYearDuesBalance,
  getMemberDuesBalance,
  activeYearLedgers,
  applyProfileLifecycle,
  hasAnyPaidActiveYearLedger,
  isDuesPaid,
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
const MAIN_2026 = { ...EVENT, id: "event-2026" };
const SECOND_2026 = { ...EVENT, id: "event-2026-b" };

// playa-0i3qp.11.28: profiles.status is org membership, driven by every ledger of the active year.
describe("activeYearLedgers", () => {
  it("lists every event the year-only resolver places in the year", async () => {
    m.resolveYearOnlyEvent.mockResolvedValue({ status: "ambiguous", candidates: [MAIN_2026, SECOND_2026] });
    await expect(activeYearLedgers("org", 2026, TX)).resolves.toEqual({
      year: 2026,
      eventIds: ["event-2026", "event-2026-b"],
    });
    expect(m.resolveYearOnlyEvent).toHaveBeenCalledWith("org", 2026, TX);
  });

  it("lists the year's only event, or none for an annual year", async () => {
    m.resolveYearOnlyEvent.mockResolvedValueOnce({ status: "matched", event: MAIN_2026 });
    await expect(activeYearLedgers("org", 2026)).resolves.toEqual({ year: 2026, eventIds: ["event-2026"] });
    m.resolveYearOnlyEvent.mockResolvedValueOnce({ status: "missing" });
    await expect(activeYearLedgers("org", 2026)).resolves.toEqual({ year: 2026, eventIds: [] });
  });
});

describe("profileLifecycleSkipReason", () => {
  beforeEach(() => m.getActiveYear.mockResolvedValue({ year: 2026 }));

  it("lets each of two same-year events apply", async () => {
    m.resolveYearOnlyEvent.mockResolvedValue({ status: "ambiguous", candidates: [MAIN_2026, SECOND_2026] });
    await expect(profileLifecycleSkipReason("org", { year: 2026, eventId: "event-2026" })).resolves.toBeNull();
    await expect(profileLifecycleSkipReason("org", { year: 2026, eventId: "event-2026-b" })).resolves.toBeNull();
    await expect(profileLifecycleSkipReason("org", { year: 2026 })).resolves.toBeNull();
  });

  // playa-0i3qp.11.3.16: refunding a 2025 payment must not demote a member fully paid for 2026.
  it("keeps another year's event or annual ledger ledger-only", async () => {
    m.resolveYearOnlyEvent.mockResolvedValue({ status: "matched", event: MAIN_2026 });
    await expect(profileLifecycleSkipReason("org", { year: 2025, eventId: "event-2025" })).resolves.toBe(
      "not_current_ledger",
    );
    await expect(profileLifecycleSkipReason("org", { year: 2025 })).resolves.toBe("not_current_ledger");
    await expect(profileLifecycleSkipReason("org", { year: 2026, eventId: "event-x" })).resolves.toBe(
      "not_current_ledger",
    );
  });

  it("keeps an archived event of the active year (archive is read-only, not out of the year)", async () => {
    m.resolveYearOnlyEvent.mockResolvedValue({ status: "matched", event: { ...MAIN_2026, status: "archived" } });
    await expect(profileLifecycleSkipReason("org", { year: 2026, eventId: "event-2026" })).resolves.toBeNull();
  });

  it("changes no status when no camp year is active", async () => {
    m.getActiveYear.mockResolvedValue(null);
    await expect(profileLifecycleSkipReason("org", { year: 2026 })).resolves.toBe("no_active_year");
    expect(m.resolveYearOnlyEvent).not.toHaveBeenCalled();
  });
});

describe("hasAnyPaidActiveYearLedger", () => {
  it("checks the confirmed, paid events of the set or the year's annual ledger, as bound parameters", async () => {
    const execute = vi.fn().mockResolvedValue([{ paid: true }]);
    await expect(
      hasAnyPaidActiveYearLedger({ execute } as never, "org", "member", {
        year: 2026,
        eventIds: ["event-2026", "event-2026-b"],
      }),
    ).resolves.toBe(true);

    const query = dialect.sqlToQuery(execute.mock.calls[0]?.[0]);
    expect(query.sql).toContain("event_user_payment_status");
    expect(query.sql).toContain("participation_status = 'confirmed'");
    expect(query.sql).toContain("payment_status = 'paid'");
    expect(query.sql).toContain("public.get_payment_status(");
    expect(query.params).toEqual(expect.arrayContaining(["org", "member", "event-2026", "event-2026-b", 2026]));
  });

  it("reads only the annual ledger for a year with no event", async () => {
    const execute = vi.fn().mockResolvedValue([{ paid: false }]);
    await expect(
      hasAnyPaidActiveYearLedger({ execute } as never, "org", "member", { year: 2026, eventIds: [] }),
    ).resolves.toBe(false);
    expect(dialect.sqlToQuery(execute.mock.calls[0]?.[0]).sql).not.toContain("event_user_payment_status");
  });
});

/**
 * A writer's transaction for the gate. `execute` answers in call order: the confirmed-participation
 * check (promotions with an event scope only), then the any-paid read.
 */
function gateTx(opts: { status?: string; confirmed?: boolean; paid: boolean; updated?: boolean }) {
  const calls: string[] = [];
  const lock = { from: vi.fn(), where: vi.fn(), for: vi.fn() };
  lock.from.mockReturnValue(lock);
  lock.where.mockReturnValue(lock);
  lock.for.mockImplementation(async (mode: string) => {
    calls.push(`lock ${mode}`);
    return opts.status ? [{ status: opts.status }] : [];
  });
  const execute = vi.fn(async (query: unknown) => {
    const text = dialect.sqlToQuery(query as never).sql;
    if (text.includes("event_participations")) {
      calls.push("participation");
      return [{ ok: opts.confirmed ?? true }];
    }
    calls.push("paid");
    return [{ paid: opts.paid }];
  });
  const set = vi.fn();
  const update = vi.fn(() => {
    calls.push("update");
    return { set };
  });
  set.mockReturnValue({
    where: () => ({ returning: async () => (opts.updated === false ? [] : [{ id: "member" }]) }),
  });
  return { tx: { select: vi.fn(() => lock), query: {}, execute, update } as never, calls, set, lock };
}

describe("applyProfileLifecycle", () => {
  const promote = { action: "recordManualPayment", memberId: "member", to: "active" } as const;
  const demote = { action: "recordRefund", memberId: "member", to: "approved" } as const;

  beforeEach(() => {
    m.getActiveYear.mockResolvedValue({ year: 2026 });
    m.resolveYearOnlyEvent.mockResolvedValue({ status: "ambiguous", candidates: [MAIN_2026, SECOND_2026] });
  });

  it("locks the profile, then reads the ledgers, then promotes a confirmed participant of one paid event", async () => {
    const { tx, calls, set } = gateTx({ status: "approved", paid: true });

    await expect(applyProfileLifecycle(tx, "org", { year: 2026, eventId: "event-2026" }, promote)).resolves.toBe(true);

    expect(calls).toEqual(["lock no key update", "participation", "paid", "update"]);
    expect(set).toHaveBeenCalledWith(expect.objectContaining({ status: "active" }));
    expect(m.logInfo).not.toHaveBeenCalled();
  });

  it("does not promote a member whose participation in the event is not confirmed", async () => {
    const { tx, calls } = gateTx({ status: "approved", confirmed: false, paid: true });

    await expect(applyProfileLifecycle(tx, "org", { year: 2026, eventId: "event-2026" }, promote)).resolves.toBe(false);
    expect(calls).toEqual(["lock no key update", "participation"]);
  });

  it("does not promote while no active-year ledger is paid", async () => {
    const { tx, calls } = gateTx({ status: "approved", paid: false });

    await expect(applyProfileLifecycle(tx, "org", { year: 2026 }, promote)).resolves.toBe(false);
    expect(calls).toEqual(["lock no key update", "paid"]);
  });

  it("keeps a member active after refunding one of two paid events", async () => {
    const { tx, calls } = gateTx({ status: "active", paid: true });

    await expect(applyProfileLifecycle(tx, "org", { year: 2026, eventId: "event-2026" }, demote)).resolves.toBe(false);
    expect(calls).toEqual(["lock no key update", "paid"]);
  });

  it("demotes once the refund leaves no active-year ledger paid", async () => {
    const { tx, set } = gateTx({ status: "active", paid: false });

    await expect(applyProfileLifecycle(tx, "org", { year: 2026, eventId: "event-2026-b" }, demote)).resolves.toBe(true);
    expect(set).toHaveBeenCalledWith({ status: "approved" });
  });

  it("reports no change when a concurrent writer already moved the status", async () => {
    const { tx } = gateTx({ status: "active", paid: false, updated: false });
    await expect(applyProfileLifecycle(tx, "org", { year: 2026 }, demote)).resolves.toBe(false);
  });

  it.each([
    ["a promotion for an active member", "active", promote],
    ["a demotion for an approved member", "approved", demote],
    ["a member outside the org", undefined, promote],
  ] as const)("skips %s without reading any ledger", async (_label, status, change) => {
    const { tx, calls } = gateTx({ status, paid: true });

    await expect(applyProfileLifecycle(tx, "org", { year: 2026 }, change)).resolves.toBe(false);
    expect(calls).toEqual(["lock no key update"]);
    expect(m.getActiveYear).not.toHaveBeenCalled();
  });

  // playa-0i3qp.11.28 behaviour change: a Givebutter payment for a year that is not active promotes no one.
  it("skips another year's ledger as not_current_ledger and logs why", async () => {
    const { tx, calls } = gateTx({ status: "approved", paid: true });
    const change = { action: "givebutterTicketActivation", memberId: "member", to: "active" } as const;

    await expect(applyProfileLifecycle(tx, "org", { year: 2025 }, change)).resolves.toBe(false);

    expect(calls).toEqual(["lock no key update"]);
    expect(m.logInfo).toHaveBeenCalledWith("payment_lifecycle_skipped", {
      action: "givebutterTicketActivation",
      extra: {
        event: "payment_lifecycle_skipped",
        reason: "not_current_ledger",
        orgId: "org",
        memberId: "member",
        to: "active",
        year: 2025,
        eventId: null,
      },
    });
  });

  // A writer calls this inside its transaction; a second pooled connection per call can exhaust a
  // small pool under concurrent refunds and hang (Copilot, #2306).
  it("runs every read on the given transaction and never on the global client", async () => {
    const { tx } = gateTx({ status: "active", paid: true });

    await applyProfileLifecycle(tx, "org", { year: 2026, eventId: "event-2026" }, demote);

    expect(m.getActiveYear).toHaveBeenCalledWith("org", tx);
    expect(m.resolveYearOnlyEvent).toHaveBeenCalledWith("org", 2026, tx);
    expect(m.select).not.toHaveBeenCalled();
    expect(m.execute).not.toHaveBeenCalled();
  });
});
