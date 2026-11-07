import { EventReadOnlyError } from "@playa-os/portal-infra/errors";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const h = vi.hoisted(() => ({
  requireAdminContext: vi.fn(),
  hasAdminRole: vi.fn(),
  getRequestEventScope: vi.fn(),
  resolveRenderedEventScope: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: h.requireAdminContext }));
vi.mock("@playa-os/portal-auth/roles", () => ({ hasAdminRole: h.hasAdminRole }));
vi.mock("@/lib/request-event-scope", () => ({
  getRequestEventScope: h.getRequestEventScope,
  resolveRenderedEventScope: h.resolveRenderedEventScope,
}));

import {
  assertDatesInShiftScope,
  assertShiftRowInScope,
  getShiftPageScope,
  requireShiftOperator,
  requireShiftReadScope,
  requireShiftScope,
  shiftRowInScope,
  shiftScopeColumns,
} from "./shift-scope";

const EVENT_A = "0b7c6a8e-1f2d-4c3b-9a8e-7d6c5b4a3f21";
const EVENT_B = "6f1e2d3c-4b5a-4968-8776-655443322110";
const ctx = { orgId: "org-1", profileId: "p-1", userId: "p-1", role: "member" };
const eventScope = (id: string, status: "published" | "archived" = "published") => ({
  kind: "event" as const,
  year: 2026,
  event: { id, status },
});

beforeEach(() => {
  h.requireAdminContext.mockReset().mockResolvedValue(ctx);
  h.hasAdminRole.mockReset().mockResolvedValue(true);
  h.getRequestEventScope.mockReset().mockResolvedValue(eventScope(EVENT_A));
  h.resolveRenderedEventScope.mockReset().mockResolvedValue(eventScope(EVENT_A));
});

describe("shift planner gate (decision 6)", () => {
  it("scopes an operations delegate as an organizer for the manage check", async () => {
    await requireShiftScope(EVENT_A);

    expect(h.hasAdminRole).toHaveBeenCalledWith("operations");
    expect(h.resolveRenderedEventScope).toHaveBeenCalledWith(
      { orgId: "org-1", profileId: "p-1", role: "admin" },
      EVENT_A,
      "manage",
    );
  });

  it("refuses an admin context without the operations role, before resolving any scope", async () => {
    h.hasAdminRole.mockResolvedValue(false);

    await expect(requireShiftScope(EVENT_A)).rejects.toThrow("Operations role required");
    expect(h.resolveRenderedEventScope).not.toHaveBeenCalled();
    expect(await getShiftPageScope()).toBeNull();
    expect(h.getRequestEventScope).not.toHaveBeenCalled();
  });

  it("refuses a plain member at requireAdminContext", async () => {
    h.requireAdminContext.mockRejectedValue(new Error("Admin access required"));

    await expect(requireShiftScope(EVENT_A)).rejects.toThrow("Admin access required");
    expect(h.hasAdminRole).not.toHaveBeenCalled();
  });

  it("resolves the page scope with the same elevated actor", async () => {
    const page = await getShiftPageScope();

    expect(page).toMatchObject({ orgId: "org-1", userId: "p-1", scope: eventScope(EVENT_A) });
    expect(h.getRequestEventScope).toHaveBeenCalledWith({ orgId: "org-1", profileId: "p-1", role: "admin" }, "manage");
  });
});

describe("requireShiftOperator (org-wide planner settings)", () => {
  it("admits a delegate holding the operations role", async () => {
    await expect(requireShiftOperator()).resolves.toEqual({ orgId: "org-1", profileId: "p-1", role: "member" });
    expect(h.hasAdminRole).toHaveBeenCalledWith("operations");
  });

  it("refuses a finance-only delegate", async () => {
    // hasAdminRole("operations") is false for a delegate whose adminRoles are only ["finance"].
    h.hasAdminRole.mockImplementation(async (role: string) => role === "finance");

    await expect(requireShiftOperator()).rejects.toThrow("Operations role required");
  });

  it("refuses a plain member at the admin gate", async () => {
    h.requireAdminContext.mockRejectedValue(new Error("Admin access required"));

    await expect(requireShiftOperator()).rejects.toThrow("Admin access required");
    expect(h.hasAdminRole).not.toHaveBeenCalled();
  });
});

describe("rendered scope", () => {
  it("maps an event token to that event's shift scope", async () => {
    expect(await requireShiftScope(EVENT_A)).toEqual({
      orgId: "org-1",
      profileId: "p-1",
      scope: { year: 2026, eventId: EVENT_A },
    });
  });

  it("maps an annual token to the year's untagged shifts", async () => {
    h.resolveRenderedEventScope.mockResolvedValue({ kind: "annual", year: 2025 });

    expect((await requireShiftScope("annual:2025")).scope).toEqual({ year: 2025 });
  });

  it("refuses writes to an archived event centrally but lets the planner's lookups read it", async () => {
    // The central resolver (ADR-132): default write access refuses an archived event.
    h.resolveRenderedEventScope.mockImplementation(async (_actor, _token, _op, options?: { access?: string }) => {
      if (options?.access !== "read") throw new EventReadOnlyError();
      return eventScope(EVENT_A, "archived");
    });

    await expect(requireShiftScope(EVENT_A)).rejects.toBeInstanceOf(EventReadOnlyError);
    expect((await requireShiftReadScope(EVENT_A)).scope).toEqual({ year: 2026, eventId: EVENT_A });
    // Writes keep the resolver's default; only the lookup entry opens read access.
    expect(h.resolveRenderedEventScope.mock.calls[0]).toHaveLength(3);
    expect(h.resolveRenderedEventScope.mock.calls[1][3]).toEqual({ access: "read" });
  });

  it("gates the lookup entry like the write entry, before resolving any scope", async () => {
    h.hasAdminRole.mockResolvedValue(false);

    await expect(requireShiftReadScope(EVENT_A)).rejects.toThrow("Operations role required");
    expect(h.resolveRenderedEventScope).not.toHaveBeenCalled();
  });
});

describe("shiftRowInScope", () => {
  it("keeps two same-year events apart", () => {
    const rowA = { event_id: EVENT_A, year: 2026 };
    expect(shiftRowInScope(rowA, { year: 2026, eventId: EVENT_A })).toBe(true);
    expect(shiftRowInScope(rowA, { year: 2026, eventId: EVENT_B })).toBe(false);
  });

  it("puts an aligned legacy shift (event_id backfilled) in the event scope, not the annual one", () => {
    // The 20261101130000 backfill tagged legacy shifts with their year's main event.
    const aligned = { event_id: EVENT_A, year: 2026 };
    expect(shiftRowInScope(aligned, { year: 2026, eventId: EVENT_A })).toBe(true);
    expect(shiftRowInScope(aligned, { year: 2026 })).toBe(false);
  });

  it("limits the annual scope to that year's untagged shifts", () => {
    expect(shiftRowInScope({ event_id: null, year: 2025 }, { year: 2025 })).toBe(true);
    expect(shiftRowInScope({ event_id: null, year: 2024 }, { year: 2025 })).toBe(false);
    expect(shiftRowInScope({ event_id: null, year: 2026 }, { year: 2026, eventId: EVENT_A })).toBe(false);
  });

  it("compares event ids case-insensitively", () => {
    expect(shiftRowInScope({ event_id: EVENT_A, year: 2026 }, { year: 2026, eventId: EVENT_A.toUpperCase() })).toBe(
      true,
    );
  });

  it("reports a foreign or missing row as not found", () => {
    expect(() => assertShiftRowInScope(undefined, { year: 2026 })).toThrow("Shift not found");
    expect(() => assertShiftRowInScope({ event_id: EVENT_B, year: 2026 }, { year: 2026, eventId: EVENT_A })).toThrow(
      "Shift not found",
    );
  });
});

describe("new rows", () => {
  it("take the scope's event and year, never the clock's", () => {
    expect(shiftScopeColumns({ year: 2026, eventId: EVENT_A })).toEqual({ year: 2026, eventId: EVENT_A });
    expect(shiftScopeColumns({ year: 2025 })).toEqual({ year: 2025, eventId: null });
  });

  it("refuse a date outside the scope's year", () => {
    expect(() => assertDatesInShiftScope(["2026-08-30"], { year: 2026, eventId: EVENT_A })).not.toThrow();
    expect(() => assertDatesInShiftScope(["2026-08-30", "2027-01-02"], { year: 2026, eventId: EVENT_A })).toThrow(
      "Shift date 2027-01-02 is outside this event's year (2026)",
    );
  });
});

describe("requireShiftReadScope callers", () => {
  // One allowlisted read entry could be misused by a write action; pin who may call it.
  const PORTAL_SRC = join(__dirname, "../../..");
  const READ_SCOPE_CALLERS = ["app/admin/shifts/shift-query-actions.ts", "app/admin/shifts/shift-scope.ts"];

  it("is used only by the planner's lookup actions", () => {
    const callers = (readdirSync(PORTAL_SRC, { recursive: true }) as string[])
      .filter((name) => /\.tsx?$/.test(name) && !/\.test(-harness)?\.tsx?$/.test(name))
      .filter((name) => readFileSync(join(PORTAL_SRC, name), "utf8").includes("requireShiftReadScope"))
      .map((name) => name.split("\\").join("/"))
      .sort();
    expect(callers).toEqual(READ_SCOPE_CALLERS);
  });

  it("serves lookups that never write", () => {
    const source = readFileSync(join(__dirname, "shift-query-actions.ts"), "utf8");
    expect(source).not.toMatch(/\.(insert|update|delete)\(|\.transaction\(|requireShiftScope\(/);
  });

  it.each(["shift-crud-actions.ts", "shift-batch-actions.ts", "shift-assignment-actions.ts", "shift-type-actions.ts"])(
    "is never imported by the write actions in %s",
    (file) => {
      expect(readFileSync(join(__dirname, file), "utf8")).not.toContain("requireShiftReadScope");
    },
  );
});

describe("shift planner reads no legacy year authority", () => {
  it("never calls getActiveYear from the planner's page or actions", () => {
    const dir = __dirname;
    const offenders = readdirSync(dir)
      .filter((name) => /\.tsx?$/.test(name) && !/\.test(-harness)?\.tsx?$/.test(name))
      .filter((name) => readFileSync(join(dir, name), "utf8").includes("getActiveYear"));
    expect(offenders).toEqual([]);
  });
});
