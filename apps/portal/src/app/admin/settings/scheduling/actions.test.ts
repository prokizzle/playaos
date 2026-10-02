import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Tier 2 coverage (PLA-211): scheduling mutations are ownership-gated (an admin
 * may only touch their own interviewer row) and run on `dbAdmin` (RLS bypassed).
 * Lookups and deletes are asserted org-scoped via inspectable eq pairs.
 *
 * NOTE: `interviewers.user_id` is a FK to `profiles.id` (the per-org profile PK),
 * so `UNIQUE (user_id)` is `UNIQUE (profile_id)` — already org-scoped by
 * construction. The upsert conflict target matches that key.
 */

interface Condition {
  type: string;
  left?: unknown;
  right?: unknown;
  conditions?: Condition[];
}

const h = vi.hoisted(() => {
  const state = {
    interviewerFindFirst: vi.fn(),
    availabilityFindFirst: vi.fn(),
    overrideFindFirst: vi.fn(),
    interviewerWheres: [] as unknown[],
    deleteWheres: [] as unknown[],
    insertValues: vi.fn(),
    insertReturning: [] as unknown[][],
    onConflict: [] as unknown[],
  };
  return {
    state,
    mockInsert: vi.fn(() => ({
      values: (values: unknown) => {
        state.insertValues(values);
        return {
          returning: () => Promise.resolve(state.insertReturning.shift() ?? []),
          onConflictDoUpdate: (args: unknown) => {
            state.onConflict.push(args);
            return { returning: () => Promise.resolve(state.insertReturning.shift() ?? []) };
          },
        };
      },
    })),
    mockDelete: vi.fn(() => ({
      where: (cond: unknown) => {
        state.deleteWheres.push(cond);
        return Promise.resolve(undefined);
      },
    })),
    mockRequireAdminContext: vi.fn(),
    mockSettingsScheduling: vi.fn(),
    mockLogInfo: vi.fn(),
  };
});

vi.mock("drizzle-orm", () => ({
  and: (...conditions: Condition[]): Condition => ({ type: "and", conditions }),
  eq: (left: unknown, right: unknown): Condition => ({ type: "eq", left, right }),
}));

const schema = vi.hoisted(
  () =>
    new Proxy({} as Record<string, unknown>, {
      get: (target, prop: string | symbol) => {
        if (typeof prop !== "string" || prop === "__esModule") return undefined;
        if (!target[prop]) {
          target[prop] = new Proxy(
            { __table: prop },
            { get: (_t, col: string | symbol) => (col === "__table" ? prop : `${prop}.${String(col)}`) },
          );
        }
        return target[prop];
      },
      has: () => true,
    }),
);

vi.mock("@playa-os/db/schema", () => schema);

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      interviewers: {
        findFirst: (args: { where: unknown }) => {
          h.state.interviewerWheres.push(args.where);
          return h.state.interviewerFindFirst(args);
        },
      },
      interviewerAvailability: { findFirst: h.state.availabilityFindFirst },
      availabilityOverrides: { findFirst: h.state.overrideFindFirst },
    },
    insert: h.mockInsert,
    delete: h.mockDelete,
  },
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: h.mockRequireAdminContext }));
vi.mock("@playa-os/portal-infra/cache", () => ({ invalidate: { settingsScheduling: h.mockSettingsScheduling } }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
  logInfo: h.mockLogInfo,
}));

import { ForbiddenError } from "@playa-os/portal-infra/errors/errors";

import { addOverride, deleteAvailability, deleteOverride, updateAvailability, updateSchedulingType } from "./actions";

function hasEq(condition: unknown, left: string, right: unknown): boolean {
  const c = condition as Condition | undefined;
  if (!c || typeof c !== "object") return false;
  if (c.type === "and") return (c.conditions ?? []).some((sub) => hasEq(sub, left, right));
  return c.type === "eq" && c.left === left && c.right === right;
}

const AVAIL = { day_of_week: 1, start_time: "09:00", end_time: "17:00", timezone: "UTC" };
const OVERRIDE = { override_date: "2026-09-01", override_type: "block" as const, start_time: null, end_time: null };

beforeEach(() => {
  vi.clearAllMocks();
  h.state.interviewerWheres.length = 0;
  h.state.deleteWheres.length = 0;
  h.state.insertReturning.length = 0;
  h.state.onConflict.length = 0;
  h.mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", userId: "user-1", profileId: "user-1", role: "admin" });
});

describe("updateAvailability", () => {
  it("verifies ownership (org-scoped) and inserts with the org stamp", async () => {
    h.state.interviewerFindFirst.mockResolvedValue({ id: "i-1", userId: "user-1" });
    h.state.insertReturning.push([{ id: "av-1", dayOfWeek: 1, startTime: "09:00", endTime: "17:00", timezone: "UTC" }]);

    const result = await updateAvailability("i-1", AVAIL);

    expect(result.success).toBe(true);
    if (result.success)
      expect(result.data).toEqual({
        id: "av-1",
        day_of_week: 1,
        start_time: "09:00",
        end_time: "17:00",
        timezone: "UTC",
      });
    expect(hasEq(h.state.interviewerWheres[0], "interviewers.orgId", "org-1")).toBe(true);
    expect(h.state.insertValues).toHaveBeenCalledWith(
      expect.objectContaining({ interviewerId: "i-1", dayOfWeek: 1, orgId: "org-1" }),
    );
  });

  it("rejects an interviewer that belongs to another user", async () => {
    h.state.interviewerFindFirst.mockResolvedValue({ id: "i-1", userId: "someone-else" });

    const result = await updateAvailability("i-1", AVAIL);

    expect(result.success).toBe(false);
    expect(h.state.insertValues).not.toHaveBeenCalled();
  });

  it("is admin-gated", async () => {
    h.mockRequireAdminContext.mockRejectedValueOnce(new ForbiddenError());
    const result = await updateAvailability("i-1", AVAIL);
    expect(result.success).toBe(false);
    expect(h.state.insertValues).not.toHaveBeenCalled();
  });
});

describe("deleteAvailability", () => {
  it("verifies ownership and deletes scoped to the id AND the org", async () => {
    h.state.availabilityFindFirst.mockResolvedValue({ id: "av-1", interviewerId: "i-1" });
    h.state.interviewerFindFirst.mockResolvedValue({ userId: "user-1" });

    const result = await deleteAvailability("av-1");

    expect(result.success).toBe(true);
    expect(hasEq(h.state.deleteWheres[0], "interviewerAvailability.id", "av-1")).toBe(true);
    expect(hasEq(h.state.deleteWheres[0], "interviewerAvailability.orgId", "org-1")).toBe(true);
  });

  it("rejects a missing/foreign availability with NOT_FOUND", async () => {
    h.state.availabilityFindFirst.mockResolvedValue(null);
    const result = await deleteAvailability("foreign");
    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("NOT_FOUND");
    expect(h.mockDelete).not.toHaveBeenCalled();
  });

  it("rejects an availability whose interviewer belongs to another user", async () => {
    h.state.availabilityFindFirst.mockResolvedValue({ id: "av-1", interviewerId: "i-1" });
    h.state.interviewerFindFirst.mockResolvedValue({ userId: "someone-else" });
    const result = await deleteAvailability("av-1");
    expect(result.success).toBe(false);
    expect(h.mockDelete).not.toHaveBeenCalled();
  });
});

describe("addOverride", () => {
  it("verifies ownership and inserts with the org stamp", async () => {
    h.state.interviewerFindFirst.mockResolvedValue({ id: "i-1", userId: "user-1" });
    h.state.insertReturning.push([
      { id: "ov-1", overrideDate: "2026-09-01", overrideType: "block", startTime: null, endTime: null, reason: null },
    ]);

    const result = await addOverride("i-1", OVERRIDE);

    expect(result.success).toBe(true);
    expect(h.state.insertValues).toHaveBeenCalledWith(
      expect.objectContaining({ interviewerId: "i-1", orgId: "org-1" }),
    );
  });

  it("rejects a non-owner", async () => {
    h.state.interviewerFindFirst.mockResolvedValue({ id: "i-1", userId: "someone-else" });
    const result = await addOverride("i-1", OVERRIDE);
    expect(result.success).toBe(false);
    expect(h.state.insertValues).not.toHaveBeenCalled();
  });
});

describe("deleteOverride", () => {
  it("verifies ownership and deletes scoped to the id AND the org", async () => {
    h.state.overrideFindFirst.mockResolvedValue({ id: "ov-1", interviewerId: "i-1" });
    h.state.interviewerFindFirst.mockResolvedValue({ userId: "user-1" });

    const result = await deleteOverride("ov-1");

    expect(result.success).toBe(true);
    expect(hasEq(h.state.deleteWheres[0], "availabilityOverrides.id", "ov-1")).toBe(true);
    expect(hasEq(h.state.deleteWheres[0], "availabilityOverrides.orgId", "org-1")).toBe(true);
  });

  it("rejects a missing/foreign override with NOT_FOUND", async () => {
    h.state.overrideFindFirst.mockResolvedValue(null);
    const result = await deleteOverride("foreign");
    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("NOT_FOUND");
  });
});

describe("updateSchedulingType", () => {
  it("upserts the interviewer row with the session org and no external url for google", async () => {
    h.state.insertReturning.push([{ id: "i-1", schedulingType: "google" }]);

    const result = await updateSchedulingType("google");

    expect(result.success).toBe(true);
    expect(h.state.insertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "user-1",
        schedulingType: "google",
        externalSchedulingUrl: null,
        orgId: "org-1",
      }),
    );
    // The upsert targets the profile-scoped unique key (`user_id` → profiles.id).
    expect(h.state.onConflict[0]).toEqual(expect.objectContaining({ target: ["interviewers.userId"] }));
    expect(h.mockLogInfo).toHaveBeenCalledOnce();
  });

  it("keeps an external url when schedulingType is external", async () => {
    h.state.insertReturning.push([{ id: "i-1" }]);

    await updateSchedulingType("external", "https://cal.example.com/me");

    expect(h.state.insertValues).toHaveBeenCalledWith(
      expect.objectContaining({ externalSchedulingUrl: "https://cal.example.com/me" }),
    );
  });

  it("rejects an invalid external url", async () => {
    const result = await updateSchedulingType("external", "not-a-url");
    expect(result.success).toBe(false);
    expect(h.state.insertValues).not.toHaveBeenCalled();
  });
});
