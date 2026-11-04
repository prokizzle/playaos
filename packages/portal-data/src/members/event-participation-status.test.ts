import { assertEventAccess } from "@playa-os/portal-auth/event-access";
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  lockOrg: vi.fn(),
  lockedRow: vi.fn(),
  lockJoin: vi.fn(),
  lockFor: vi.fn(),
  updateSet: vi.fn(),
  updateWhere: vi.fn(),
  auditValues: vi.fn(),
  rosterRows: vi.fn(),
  rosterJoin: vi.fn(),
  rosterWhere: vi.fn(),
}));

vi.mock("@playa-os/db/client", () => {
  const tx = {
    select: () => ({
      from: () => ({
        innerJoin: (_table: unknown, on: unknown) => {
          db.lockJoin(on);
          return { where: () => ({ limit: () => ({ for: (...args: unknown[]) => db.lockFor(...args) }) }) };
        },
      }),
    }),
    update: () => ({
      set: (values: unknown) => {
        db.updateSet(values);
        return { where: (where: unknown) => db.updateWhere(where) };
      },
    }),
    insert: () => ({ values: (values: unknown) => db.auditValues(values) }),
  };
  return {
    dbAdmin: {
      transaction: (fn: (t: typeof tx) => unknown) => fn(tx),
      select: () => ({
        from: () => ({
          innerJoin: (_table: unknown, on: unknown) => {
            db.rosterJoin(on);
            return {
              where: (where: unknown) => {
                db.rosterWhere(where);
                return { orderBy: () => db.rosterRows() };
              },
            };
          },
        }),
      }),
    },
  };
});

vi.mock("@playa-os/db/plan-limits", async () => {
  const { dbAdmin } = await import("@playa-os/db/client");
  return {
    runWithOrgLock: (orgId: string, fn: Parameters<typeof dbAdmin.transaction>[0]) => {
      db.lockOrg(orgId);
      return dbAdmin.transaction(fn);
    },
  };
});

vi.mock("@playa-os/db/schema", () => ({
  eventParticipations: {
    id: "ep.id",
    orgId: "ep.orgId",
    eventId: "ep.eventId",
    profileId: "ep.profileId",
    status: "ep.status",
    attendanceResponse: "ep.attendanceResponse",
    decidedAt: "ep.decidedAt",
  },
  profiles: { id: "p.id", orgId: "p.orgId", name: "p.name", email: "p.email" },
  profileEditLogs: {},
  events: { id: "ev.id", orgId: "ev.orgId", name: "ev.name" },
}));

vi.mock("drizzle-orm", () => ({
  and: (...a: unknown[]) => ({ and: a }),
  eq: (...a: unknown[]) => ({ eq: a }),
  asc: (a: unknown) => ({ asc: a }),
  sql: (strings: TemplateStringsArray) => ({ sql: strings.join("") }),
}));

import { canDecideParticipation, decideEventParticipation, listEventRoster } from "./event-participation-status";

const INPUT = {
  orgId: "org-1",
  eventId: "event-1",
  participationId: "part-1",
  editorProfileId: "admin-1",
};

beforeEach(() => {
  for (const mock of Object.values(db)) mock.mockReset();
  db.updateWhere.mockResolvedValue(undefined);
  db.auditValues.mockResolvedValue(undefined);
  db.lockFor.mockImplementation(() => db.lockedRow());
});

describe("canDecideParticipation", () => {
  it.each(["pending", "legacy_unknown"] as const)("lets an admin confirm, waitlist or decline a %s row", (from) => {
    expect(canDecideParticipation(from, "confirmed")).toBe(true);
    expect(canDecideParticipation(from, "waitlisted")).toBe(true);
    expect(canDecideParticipation(from, "declined")).toBe(true);
  });

  it("moves a waitlisted row on, but not back onto the waitlist", () => {
    expect(canDecideParticipation("waitlisted", "confirmed")).toBe(true);
    expect(canDecideParticipation("waitlisted", "declined")).toBe(true);
    expect(canDecideParticipation("waitlisted", "waitlisted")).toBe(false);
  });

  it.each(["confirmed", "declined", "cancelled"] as const)("leaves a decided %s row alone", (from) => {
    expect(canDecideParticipation(from, "confirmed")).toBe(false);
    expect(canDecideParticipation(from, "declined")).toBe(false);
  });
});

describe("decideEventParticipation", () => {
  it("confirms a legacy_unknown participant in the given event and audit-logs the change", async () => {
    db.lockedRow.mockResolvedValue([
      { id: "part-1", profileId: "member-1", status: "legacy_unknown", eventName: "Burn 2027" },
    ]);

    await expect(decideEventParticipation({ ...INPUT, decision: "confirmed" })).resolves.toEqual({
      participationId: "part-1",
      profileId: "member-1",
      from: "legacy_unknown",
      to: "confirmed",
    });

    expect(db.updateSet).toHaveBeenCalledWith(
      expect.objectContaining({ status: "confirmed", decidedAt: expect.anything() }),
    );
    const where = JSON.stringify(db.updateWhere.mock.calls[0][0]);
    for (const scope of ["org-1", "event-1", "part-1", "legacy_unknown"]) expect(where).toContain(scope);
    expect(db.auditValues).toHaveBeenCalledWith({
      orgId: "org-1",
      profileId: "member-1",
      editorUserId: "admin-1",
      changes: { "Burn 2027 participation": { from: "legacy_unknown", to: "confirmed" } },
    });
    // The event join is camp-scoped, and only the participation row is locked.
    expect(JSON.stringify(db.lockJoin.mock.calls[0][0])).toContain("org-1");
    expect(db.lockFor).toHaveBeenCalledWith("update", { of: expect.anything() });
    // The org lock comes first, the same order admin member edits take, so the two cannot deadlock.
    expect(db.lockOrg).toHaveBeenCalledWith("org-1");
    expect(db.lockOrg.mock.invocationCallOrder[0]).toBeLessThan(db.lockFor.mock.invocationCallOrder[0]);
  });

  it("refuses a participation outside the camp's event", async () => {
    db.lockedRow.mockResolvedValue([]);

    await expect(decideEventParticipation({ ...INPUT, decision: "confirmed" })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    expect(db.updateSet).not.toHaveBeenCalled();
    expect(db.auditValues).not.toHaveBeenCalled();
  });

  it("refuses to re-decide a participation that is already decided", async () => {
    db.lockedRow.mockResolvedValue([
      { id: "part-1", profileId: "member-1", status: "declined", eventName: "Burn 2027" },
    ]);

    await expect(decideEventParticipation({ ...INPUT, decision: "confirmed" })).rejects.toMatchObject({
      code: "CONFLICT",
    });
    expect(db.updateSet).not.toHaveBeenCalled();
    expect(db.auditValues).not.toHaveBeenCalled();
  });
});

describe("listEventRoster", () => {
  it("lists one event's participants with names, joining profiles inside the camp", async () => {
    const rows = [{ id: "part-1", profileId: "member-1", name: "Ada", email: "a@x", status: "pending" }];
    db.rosterRows.mockResolvedValue(rows);

    await expect(listEventRoster("org-1", "event-1")).resolves.toEqual(rows);

    expect(JSON.stringify(db.rosterJoin.mock.calls[0][0])).toContain("org-1");
    const where = JSON.stringify(db.rosterWhere.mock.calls[0][0]);
    expect(where).toContain("org-1");
    expect(where).toContain("event-1");
  });
});

describe("member write rights around an organizer's decision (playa-0i3qp.17)", () => {
  const member = { orgId: "org-1", profileId: "member-1", role: "member" };
  const published = { orgId: "org-1", status: "published" as const };

  it("keeps a legacy_unknown participant's write rights unchanged: own edits yes, confirmed-only writes no", () => {
    const legacy = { profileId: "member-1", status: "legacy_unknown" };

    expect(() => assertEventAccess(member, published, legacy, "mutate_own")).not.toThrow();
    // Shelter creation (member/shelter createShelter) needs mutate_confirmed_own.
    expect(() => assertEventAccess(member, published, legacy, "mutate_confirmed_own")).toThrow();
  });

  it("lets a former legacy_unknown participant create a shelter once an organizer confirms them", async () => {
    db.lockedRow.mockResolvedValue([
      { id: "part-1", profileId: "member-1", status: "legacy_unknown", eventName: "Burn 2027" },
    ]);

    const decided = await decideEventParticipation({ ...INPUT, decision: "confirmed" });

    const participation = { profileId: decided.profileId, status: decided.to };
    expect(() => assertEventAccess(member, published, participation, "mutate_confirmed_own")).not.toThrow();
  });
});
