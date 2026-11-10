import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/errors/helpers", () => ({ requireAuth: vi.fn() }));
vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn() }));

const mockRequireAdminProfile = vi.fn();
vi.mock("@/lib/queries/profiles", () => ({
  requireAdminProfile: (...args: unknown[]) => mockRequireAdminProfile(...args),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: vi.fn(),
}));

import { requireAuth } from "@/lib/errors/helpers";
import { logError } from "@/lib/errors/logger";
import { createServiceClient } from "@/lib/supabase/server";

import { getAdminSapPageData } from "./data";

interface SupabaseResponse {
  data: unknown | null;
  error: Error | null;
}

type TerminalMethod = "eq" | "in" | "not" | "order" | "single" | "maybeSingle";

class SupabaseQueryMock {
  select = vi.fn(() => this);
  or = vi.fn(() => this);
  eq = vi.fn(() => this.resolve("eq"));
  in = vi.fn(() => this.resolve("in"));
  not = vi.fn(() => this.resolve("not"));
  order = vi.fn(() => this.resolve("order"));
  single = vi.fn(() => this.resolve("single"));
  maybeSingle = vi.fn(() => this.resolve("maybeSingle"));

  constructor(
    private readonly response: SupabaseResponse,
    private readonly terminalMethod: TerminalMethod,
  ) {}

  private resolve(method: TerminalMethod): Promise<SupabaseResponse> | this {
    return method === this.terminalMethod ? Promise.resolve(this.response) : this;
  }
}

function ok(data: unknown = null): SupabaseResponse {
  return { data, error: null };
}

function setupSupabase(responses: SupabaseResponse[], terminals: TerminalMethod[]) {
  const queue = responses.map((response, i) => ({ response, terminal: terminals[i] ?? ("order" as TerminalMethod) }));
  const from = vi.fn((_table: string) => {
    const item = queue.shift() ?? { response: ok(), terminal: "order" as TerminalMethod };
    return new SupabaseQueryMock(item.response, item.terminal);
  });
  vi.mocked(createServiceClient).mockReturnValue({ from } as never);
  return { from };
}

function setupEmptyPage(overrides: Partial<Record<number, SupabaseResponse>> = {}) {
  const defaults: SupabaseResponse[] = [
    ok({ year: 2026, total_allocated: 5, notes: null }),
    ok([]),
    ok([]),
    ok([{ id: "u1", name: "Alice Smith", email: "alice@test.com" }]),
    ok([]),
  ].map((response, i) => overrides[i] ?? response);

  return setupSupabase(defaults, ["maybeSingle", "order", "order", "order", "order"]);
}

function setupPageWithBuildMembers(
  dayAllocations: unknown[] = [],
  assignments: unknown[] = [],
  buildCampYears: unknown[] = [],
  buildProfiles: unknown[] = [],
  availableMembers: unknown[] = [],
  assignmentCampYears: unknown[] = [],
) {
  const responses: SupabaseResponse[] = [ok(null), ok(dayAllocations), ok(assignments)];
  const terminals: TerminalMethod[] = ["maybeSingle", "order", "order"];

  if (assignments.length > 0) {
    responses.push(ok(assignmentCampYears));
    terminals.push("in");
  }

  responses.push(ok(availableMembers), ok(buildCampYears));
  terminals.push("order", "order");

  if (buildCampYears.length > 0) {
    responses.push(ok(buildProfiles));
    terminals.push("order");
  }

  return setupSupabase(responses, terminals);
}

const sampleDayAllocation = {
  id: "da1",
  year: 2026,
  access_date: "2026-08-27",
  slots_available: 5,
  notes: null,
};

const sampleAssignment = {
  id: "a1",
  user_id: "u1",
  year: 2026,
  arrival_date: "2026-08-27",
  vehicle_description: "Build Crew",
  license_plate: null,
  notes: null,
  sap_number: null,
  profile: { id: "u1", name: "Alice Smith", email: "alice@test.com" },
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ id: "admin" } as never);
  mockRequireAdminProfile.mockResolvedValue(undefined);
});

describe("getAdminSapPageData", () => {
  it("requires an authenticated admin before reading SAP data", async () => {
    setupEmptyPage();

    await getAdminSapPageData();

    expect(requireAuth).toHaveBeenCalledOnce();
    expect(mockRequireAdminProfile).toHaveBeenCalledWith(expect.anything(), "admin");
  });

  it("maps allocation totals and unassigned members", async () => {
    setupEmptyPage();

    const data = await getAdminSapPageData();

    expect(data.totalAllocated).toBe(5);
    expect(data.assignedCount).toBe(0);
    expect(data.remaining).toBe(5);
    expect(data.unassignedMembers).toEqual([{ id: "u1", name: "Alice Smith", email: "alice@test.com" }]);
  });

  it("logs and throws when an SAP query fails", async () => {
    setupEmptyPage({
      2: { data: null, error: new Error("assignments unavailable") },
    });

    await expect(getAdminSapPageData()).rejects.toThrow(/Failed to load SAP data: assignments unavailable/);
    expect(logError).toHaveBeenCalledWith(expect.any(Error), { action: "adminSapLoadAssignments" });
  });

  it("uses day allocations when present", async () => {
    setupPageWithBuildMembers([sampleDayAllocation], []);

    const data = await getAdminSapPageData();

    expect(data.hasDayAllocations).toBe(true);
    expect(data.totalAllocated).toBe(5);
    expect(data.dayAllocationData).toEqual([
      {
        id: "da1",
        accessDate: "2026-08-27",
        slotsAvailable: 5,
        assignedCount: 0,
        remaining: 5,
        notes: null,
      },
    ]);
  });

  it("returns arrival grid and table data for build-week members", async () => {
    setupPageWithBuildMembers(
      [sampleDayAllocation],
      [sampleAssignment],
      [{ user_id: "u1", build_arrival_date: "2026-08-27" }],
      [{ id: "u1", name: "Alice Smith", email: "alice@test.com" }],
      [{ id: "u2", name: "Bob Jones", email: "bob@test.com" }],
    );

    const data = await getAdminSapPageData();

    expect(data.gridMembers).toEqual([
      {
        id: "u1",
        name: "Alice Smith",
        email: "alice@test.com",
        buildArrivalDate: "2026-08-27",
        sapStatus: "allocated",
        sapArrivalDate: "2026-08-27",
        vehicleDescription: "Build Crew",
      },
    ]);
    expect(data.gridDates).toEqual(["2026-08-27", "2026-08-28", "2026-08-29", "2026-08-30"]);
    expect(data.tableAssignments[0]).toMatchObject({
      id: "a1",
      userId: "u1",
      memberName: "Alice Smith",
      memberEmail: "alice@test.com",
      memberArrivalDate: null,
    });
  });

  it("populates memberArrivalDate from assignment camp years", async () => {
    setupPageWithBuildMembers(
      [],
      [sampleAssignment],
      [],
      [],
      [],
      [{ user_id: "u1", build_arrival_date: "2026-08-27" }],
    );

    const data = await getAdminSapPageData();

    expect(data.tableAssignments[0].memberArrivalDate).toBe("2026-08-27");
  });

  it("skips the conditional profiles query when no build members exist", async () => {
    const { from } = setupEmptyPage();

    await getAdminSapPageData();

    const profilesCalls = from.mock.calls.filter(([table]) => table === "profiles");
    expect(profilesCalls).toHaveLength(1);
  });

  it("runs the conditional profiles query when build members exist", async () => {
    const { from } = setupPageWithBuildMembers(
      [],
      [],
      [{ user_id: "u1", build_arrival_date: "2026-08-27" }],
      [{ id: "u1", name: "Alice Smith", email: "alice@test.com" }],
    );

    await getAdminSapPageData();

    const profilesCalls = from.mock.calls.filter(([table]) => table === "profiles");
    expect(profilesCalls).toHaveLength(2);
  });
});
