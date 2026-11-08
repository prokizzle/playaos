import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Shelter assignment is the case CLAUDE.md singles out when warning about tenancy scoping:
 * "Scope JOIN conditions to orgId, not just the WHERE clause — e.g.
 * leftJoin(shelterAssignments, and(eq(...shelterId), eq(...orgId)))". The file sat at 35%
 * function coverage, so that warning had nothing enforcing it.
 *
 * Every read and write here is asserted to carry the org. The occupancy count matters most:
 * it is the one query whose org filter has no visible effect when it is wrong — a missing
 * filter counts another camp's occupants, so capacity is computed against the wrong
 * denominator and admins are blocked from (or allowed into) shelters for reasons no one can
 * see from the UI.
 *
 * Conditions are captured by stubbing drizzle's builders, as in
 * packages/portal-data/src/givebutter/reconciliation.test.ts.
 */

interface Condition {
  type: string;
  left?: unknown;
  right?: unknown;
  conditions?: Condition[];
}

const h = vi.hoisted(() => {
  const state = {
    shelter: null as unknown,
    existingAssignment: null as unknown,
    occupants: [] as unknown[],
    assignment: null as unknown,
    /** Every `where` condition handed to the db, tagged with the operation that used it. */
    wheres: [] as { op: string; condition: unknown }[],
    inserted: [] as unknown[],
  };

  const record = (op: string) => (condition: unknown) => {
    state.wheres.push({ op, condition });
  };

  return {
    state,
    record,
    mockRequireOperationsScope: vi.fn(),
    mockTrack: vi.fn().mockResolvedValue(undefined),
    mockIdentifyFromDb: vi.fn(),
    mockInvalidateShelters: vi.fn(),
  };
});

/** Any table/column resolves to a sentinel, so the schema list never needs maintaining. */
const schema = vi.hoisted(
  () =>
    new Proxy({} as Record<string, unknown>, {
      get: (target, prop: string) => {
        if (typeof prop !== "string" || prop === "__esModule") return undefined;
        if (!target[prop]) {
          target[prop] = new Proxy(
            {},
            { get: (_t, col: string) => (col === "__table" ? prop : `${prop}.${String(col)}`) },
          );
        }
        return target[prop];
      },
      has: () => true,
    }),
);

vi.mock("@playa-os/db/schema", () => schema);

vi.mock("drizzle-orm", () => ({
  and: (...conditions: Condition[]): Condition => ({ type: "and", conditions }),
  eq: (left: unknown, right: unknown): Condition => ({ type: "eq", left, right }),
  isNull: (left: unknown): Condition => ({ type: "isNull", left }),
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      shelters: {
        findFirst: vi.fn(async (args: { where: unknown }) => {
          h.record("shelters.findFirst")(args.where);
          return h.state.shelter;
        }),
      },
      shelterAssignments: {
        findFirst: vi.fn(async (args: { where: unknown }) => {
          h.record("shelterAssignments.findFirst")(args.where);
          return h.state.existingAssignment ?? h.state.assignment;
        }),
        findMany: vi.fn(async (args: { where: unknown }) => {
          h.record("shelterAssignments.findMany")(args.where);
          return h.state.occupants;
        }),
      },
    },
    insert: () => ({
      values: async (row: unknown) => {
        h.state.inserted.push(row);
      },
    }),
    update: () => ({
      set: () => ({
        where: async (condition: unknown) => {
          h.record("update")(condition);
        },
      }),
    }),
    delete: () => ({
      where: async (condition: unknown) => {
        h.record("delete")(condition);
      },
    }),
  },
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/operations-event-scope", () => ({ requireOperationsScope: h.mockRequireOperationsScope }));

vi.mock("@playa-os/portal-data/analytics", () => ({
  EVENTS: { SHELTER_ASSIGNMENT_REMOVED: "shelter_assignment_removed", MEMBER_ASSIGNED_TO_SHELTER: "member_assigned" },
  track: h.mockTrack,
  identifyFromDb: h.mockIdentifyFromDb,
}));

vi.mock("@playa-os/portal-data/services/fee-calculator", () => ({
  applyUserFeeAssignment: vi.fn(),
  calculateMemberFees: vi.fn(),
}));

vi.mock("@playa-os/portal-data/shelters/admin-operations", () => ({ applyAdminShelterOperation: vi.fn() }));
vi.mock("@playa-os/portal-data/shelters/owner", () => ({ OwnerShelterError: class extends Error {} }));

vi.mock("@playa-os/portal-infra/cache", () => ({ invalidate: { adminShelters: h.mockInvalidateShelters } }));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn(), logWarning: vi.fn(), logInfo: vi.fn() }));

vi.mock("@playa-os/portal-infra/errors/handler", () => ({
  withErrorHandling: async (fn: () => Promise<unknown>) => {
    try {
      return { success: true, data: await fn() };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  },
}));

import { adminAssignToShelter, approveShelterAssignment, removeShelterAssignment } from "./actions";

const TOKEN = "annual:2026";
const EVENT_A = "0b7c6a8e-1f2d-4c3b-9a8e-7d6c5b4a3f21";
const EVENT_B = "6f1e2d3c-4b5a-4968-8776-655443322110";
const ANNUAL = { orgId: "org-1", profileId: "admin-1", scope: { kind: "annual", year: 2026 } };
const EVENT_A_SCOPE = {
  orgId: "org-1",
  profileId: "admin-1",
  scope: { kind: "event", year: 2026, event: { id: EVENT_A, status: "published" } },
};

/** Every bound value in a condition tree, so scoping can be asserted. */
function boundValues(condition: unknown, out: unknown[] = []): unknown[] {
  const c = condition as Condition | undefined;
  if (!c || typeof c !== "object") return out;
  if (c.type === "and") for (const sub of c.conditions ?? []) boundValues(sub, out);
  else if (c.type === "eq") out.push(c.right);
  return out;
}

function valuesFor(op: string): unknown[] {
  return h.state.wheres.filter((w) => w.op === op).flatMap((w) => boundValues(w.condition));
}

describe("shelter admin actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.state.wheres.length = 0;
    h.state.inserted.length = 0;
    h.state.shelter = { maxOccupants: 4, eventId: null, year: 2026 };
    h.state.existingAssignment = null;
    h.state.assignment = null;
    h.state.occupants = [];
    h.mockRequireOperationsScope.mockResolvedValue(ANNUAL);
  });

  describe("adminAssignToShelter", () => {
    it("scopes every read and the insert to the caller's org", async () => {
      const result = await adminAssignToShelter(TOKEN, "shelter-1", "member-1");

      expect(result.success).toBe(true);
      for (const op of ["shelters.findFirst", "shelterAssignments.findFirst", "shelterAssignments.findMany"]) {
        expect(valuesFor(op), `${op} must be scoped to the org`).toContain("org-1");
      }
      expect(h.state.inserted[0]).toMatchObject({ shelterId: "shelter-1", userId: "member-1", orgId: "org-1" });
    });

    it("rejects a shelter that does not belong to the org", async () => {
      h.state.shelter = null;

      const result = await adminAssignToShelter(TOKEN, "shelter-from-another-camp", "member-1");

      expect(result.success).toBe(false);
      if (!result.success) expect(result.error).toMatch(/shelter/i);
      expect(h.state.inserted).toHaveLength(0);
    });

    it("rejects a member already assigned to the shelter", async () => {
      h.state.existingAssignment = { id: "assignment-1" };

      const result = await adminAssignToShelter(TOKEN, "shelter-1", "member-1");

      expect(result.success).toBe(false);
      if (!result.success) expect(result.error).toMatch(/already assigned/i);
      expect(h.state.inserted).toHaveLength(0);
    });

    it("blocks the assignment when the shelter is at capacity", async () => {
      h.state.shelter = { maxOccupants: 2, eventId: null, year: 2026 };
      h.state.occupants = [{ id: "a" }, { id: "b" }];

      const result = await adminAssignToShelter(TOKEN, "shelter-1", "member-1");

      expect(result.success).toBe(false);
      if (!result.success) expect(result.error).toContain("at capacity (2/2)");
      expect(h.state.inserted).toHaveLength(0);
    });

    it("counts every assignment toward capacity, not only confirmed ones", async () => {
      h.state.shelter = { maxOccupants: 1, eventId: null, year: 2026 };
      // The occupancy query deliberately does not filter on status, so that admin-assign
      // enforces the same ceiling the member-facing join/invite routes already do.
      h.state.occupants = [{ id: "pending-assignment" }];

      const result = await adminAssignToShelter(TOKEN, "shelter-1", "member-1");

      expect(result.success).toBe(false);
      if (!result.success) expect(result.error).toContain("at capacity (1/1)");
    });

    it("treats a shelter with no stated capacity as holding one", async () => {
      h.state.shelter = { maxOccupants: null, eventId: null, year: 2026 };
      h.state.occupants = [{ id: "a" }];

      const result = await adminAssignToShelter(TOKEN, "shelter-1", "member-1");

      expect(result.success).toBe(false);
      if (!result.success) expect(result.error).toContain("at capacity (1/1)");
    });

    it("force skips the capacity check without even counting occupants", async () => {
      h.state.shelter = { maxOccupants: 1, eventId: null, year: 2026 };
      h.state.occupants = [{ id: "a" }, { id: "b" }];

      const result = await adminAssignToShelter(TOKEN, "shelter-1", "member-1", true);

      expect(result.success).toBe(true);
      expect(h.state.inserted).toHaveLength(1);
      expect(
        h.state.wheres.some((w) => w.op === "shelterAssignments.findMany"),
        "force should not run the occupancy query at all",
      ).toBe(false);
    });
  });

  describe("approveShelterAssignment", () => {
    it("scopes both the lookup and the update to the org", async () => {
      h.state.assignment = { status: "pending", shelterId: "shelter-1", eventId: null };

      const result = await approveShelterAssignment(TOKEN, "assignment-1");

      expect(result.success).toBe(true);
      expect(valuesFor("shelterAssignments.findFirst")).toContain("org-1");
      // The update is the dangerous half: unscoped, it confirms another camp's assignment.
      expect(valuesFor("update")).toContain("org-1");
      expect(valuesFor("update")).toContain("assignment-1");
    });

    it("rejects an assignment that does not belong to the org", async () => {
      h.state.assignment = null;

      const result = await approveShelterAssignment(TOKEN, "assignment-from-another-camp");

      expect(result.success).toBe(false);
      expect(h.state.wheres.some((w) => w.op === "update")).toBe(false);
    });
  });

  describe("removeShelterAssignment", () => {
    it("scopes the delete to the org", async () => {
      h.state.assignment = { userId: "member-1", shelterId: "shelter-1", eventId: null };

      const result = await removeShelterAssignment(TOKEN, "assignment-1");

      expect(result.success).toBe(true);
      // An unscoped delete removes another camp's assignment and is unrecoverable.
      expect(valuesFor("delete")).toContain("org-1");
      expect(valuesFor("delete")).toContain("assignment-1");
    });

    it("still deletes when the assignment row has no user to attribute", async () => {
      h.state.assignment = { userId: null, shelterId: "shelter-1", eventId: null };

      const result = await removeShelterAssignment(TOKEN, "assignment-1");

      expect(result.success).toBe(true);
      expect(valuesFor("delete")).toContain("assignment-1");
      expect(h.mockTrack).not.toHaveBeenCalled();
    });
  });

  describe("event scope (ADR-132)", () => {
    it("re-authorizes the rendered scope token before reading anything", async () => {
      h.mockRequireOperationsScope.mockRejectedValue(new Error("Operations role required"));

      const result = await adminAssignToShelter(TOKEN, "shelter-1", "member-1");

      expect(result.success).toBe(false);
      expect(h.mockRequireOperationsScope).toHaveBeenCalledWith(TOKEN);
      expect(h.state.wheres).toHaveLength(0);
    });

    it("reports another year's annual shelter as missing", async () => {
      h.state.shelter = { maxOccupants: 4, eventId: null, year: 2025 };

      const result = await adminAssignToShelter(TOKEN, "shelter-1", "member-1");

      expect(result.success).toBe(false);
      if (!result.success) expect(result.error).toMatch(/shelter/i);
      expect(h.state.inserted).toHaveLength(0);
    });

    it("keeps two same-year events apart: event A's token cannot reach event B's shelter", async () => {
      h.mockRequireOperationsScope.mockResolvedValue(EVENT_A_SCOPE);
      h.state.shelter = { maxOccupants: 4, eventId: EVENT_B, year: 2026 };

      const assign = await adminAssignToShelter(EVENT_A, "shelter-b", "member-1");
      h.state.assignment = { status: "pending", shelterId: "shelter-b", eventId: EVENT_B };
      const approve = await approveShelterAssignment(EVENT_A, "assignment-b");

      expect(assign.success).toBe(false);
      expect(approve.success).toBe(false);
      expect(h.state.inserted).toHaveLength(0);
      expect(h.state.wheres.some((w) => w.op === "update")).toBe(false);
    });

    it("keeps the annual path off an event shelter", async () => {
      h.state.shelter = { maxOccupants: 4, eventId: EVENT_A, year: 2026 };
      h.state.assignment = { userId: "member-1", shelterId: "shelter-1", eventId: EVENT_A };

      const result = await removeShelterAssignment(TOKEN, "assignment-1");

      expect(result.success).toBe(false);
      expect(h.state.wheres.some((w) => w.op === "delete")).toBe(false);
    });
  });
});
