import { beforeEach, describe, expect, it, vi } from "vitest";

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const {
  mockAssertLeads,
  mockUpdate,
  mockProfileSet,
  mockWriteParticipation,
  mockTransaction,
  mockAuditInsert,
  mockTx,
  mockNameRows,
  mockStatusRows,
  callOrder,
} = vi.hoisted(() => {
  const mockUpdate = vi.fn();
  const mockProfileSet = vi.fn();
  const mockNameRows: unknown[][] = [];
  // The participation status read; an empty queue means a confirmed participation.
  const mockStatusRows: unknown[][] = [];
  const callOrder: string[] = [];
  const mockTx = {
    update: (table: { __table?: string }) => {
      mockUpdate(table.__table);
      return {
        set: (values: unknown) => {
          mockProfileSet(values);
          return {
            where: () => {
              callOrder.push("profileUpdate");
              return Promise.resolve(undefined);
            },
          };
        },
      };
    },
    // Two reads: the participation status check, and the target's name for the "isn't registered" message.
    select: (columns: Record<string, unknown>) => {
      const isStatusRead = "status" in columns;
      const chain = {
        from: () => chain,
        where: () => chain,
        limit: async () =>
          isStatusRead ? (mockStatusRows.shift() ?? [{ status: "confirmed" }]) : (mockNameRows.shift() ?? []),
      };
      return chain;
    },
  };

  return {
    mockAssertLeads: vi.fn(),
    mockUpdate,
    mockProfileSet,
    mockWriteParticipation: vi.fn(),
    mockTransaction: vi.fn(),
    mockAuditInsert: vi.fn(),
    mockTx,
    mockNameRows,
    mockStatusRows,
    callOrder,
  };
});

vi.mock("@playa-os/db/schema", () => ({
  profiles: {
    __table: "profiles",
    id: "profiles.id",
    orgId: "profiles.org_id",
    name: "profiles.name",
    firstName: "profiles.first_name",
    lastName: "profiles.last_name",
  },
  profileEditLogs: { __table: "profile_edit_logs" },
  eventParticipations: {
    id: "event_participations.id",
    orgId: "event_participations.org_id",
    status: "event_participations.status",
  },
}));
vi.mock("@playa-os/db/schema/event-participation", () => ({
  MEMBER_VISIBLE_PARTICIPATION_STATUSES: ["pending", "confirmed", "waitlisted", "legacy_unknown"],
}));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    update: mockTx.update,
    transaction: (callback: (tx: typeof mockTx) => Promise<unknown>) => mockTransaction(callback),
    insert: () => ({
      values: (values: unknown) => {
        mockAuditInsert(values);
        return Promise.resolve(undefined);
      },
    }),
  },
}));
vi.mock("@playa-os/portal-infra/errors", () => ({
  ValidationError: class ValidationError extends Error {},
  ForbiddenError: class ForbiddenError extends Error {},
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("./member-groups", () => ({ assertLeadsGroupContaining: mockAssertLeads }));
vi.mock("../participation/write", () => ({ writeParticipation: mockWriteParticipation }));
vi.mock("../participation/org-lock", () => ({ lockOrgKeyShare: vi.fn().mockResolvedValue(undefined) }));

import {
  LEADER_EDITABLE_CAMP_YEAR_FIELDS,
  LEADER_EDITABLE_PROFILE_FIELDS,
  LEADER_FORBIDDEN_FIELDS,
  updateGroupMemberProfile,
} from "./member-groups-edit";

const ANNUAL = { year: 2026 };
const EVENT = { eventId: "event-1" };
const BASE = { leaderProfileId: "leader-1", targetProfileId: "member-1", orgId: "org-1", scope: ANNUAL };
const WRITTEN = { status: "written", eventId: "event-1", participationId: "participation-1", created: false };

beforeEach(() => {
  vi.clearAllMocks();
  mockAssertLeads.mockResolvedValue("group-1");
  callOrder.length = 0;
  mockNameRows.length = 0;
  mockStatusRows.length = 0;
  mockWriteParticipation.mockReset();
  mockWriteParticipation.mockImplementation(async () => {
    callOrder.push("writeParticipation");
    return { annualYear: 2026, event: WRITTEN };
  });
  mockTransaction.mockImplementation(async (callback: (tx: typeof mockTx) => Promise<unknown>) => {
    callOrder.push("txStart");
    const result = await callback(mockTx);
    callOrder.push("txEnd");
    return result;
  });
});

describe("updateGroupMemberProfile — authorization", () => {
  it("runs the leader-relationship gate BEFORE touching any data", async () => {
    mockAssertLeads.mockRejectedValue(new Error("forbidden"));

    await expect(updateGroupMemberProfile({ ...BASE, fields: { phone: "5551234567" } })).rejects.toThrow();
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("propagates Forbidden for a cross-group / cross-org target (gate owns that)", async () => {
    mockAssertLeads.mockRejectedValue(new Error("That member isn't in a group you lead."));

    await expect(updateGroupMemberProfile({ ...BASE, fields: { tshirtSize: "L" } })).rejects.toThrow(
      /isn't in a group you lead/,
    );
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("passes the exact (leader, target, org) triple to the gate", async () => {
    await updateGroupMemberProfile({ ...BASE, fields: { phone: "555" } });
    expect(mockAssertLeads).toHaveBeenCalledWith("leader-1", "member-1", "org-1");
  });
});

describe("updateGroupMemberProfile — field allowlist", () => {
  it("updates allowlisted profile fields", async () => {
    const result = await updateGroupMemberProfile({
      ...BASE,
      fields: {
        phone: "5551234567",
        dietaryRestrictions: ["vegan"],
        hasEpipen: true,
        tshirtSize: "M",
        emergencyContactName: "Pat",
        emergencyContactRelationship: "sibling",
        emergencyContactPhone: "5559876543",
      },
    });

    expect(mockProfileSet).toHaveBeenCalledWith(
      expect.objectContaining({ phone: "5551234567", hasEpipen: true, emergencyContactName: "Pat" }),
    );
    expect(result.updatedProfileFields).toHaveLength(7);
    expect(result.groupId).toBe("group-1");
  });

  it("routes arrival/departure to writeParticipation with the caller's scope", async () => {
    const result = await updateGroupMemberProfile({
      ...BASE,
      fields: { arrivalDate: "2026-08-25", departureDate: "2026-09-02" },
    });

    expect(mockWriteParticipation).toHaveBeenCalledExactlyOnceWith(
      mockTx,
      { orgId: "org-1", profileId: "member-1", scope: ANNUAL },
      { arrivalDate: "2026-08-25", departureDate: "2026-09-02" },
      { create: false },
    );
    expect(result.updatedCampYearFields).toEqual(["arrivalDate", "departureDate"]);
    // profile row untouched when only camp-year fields change
    expect(mockProfileSet).not.toHaveBeenCalled();
  });

  it.each(LEADER_FORBIDDEN_FIELDS)("REJECTS the identity/authorization field %s", async (field) => {
    await expect(updateGroupMemberProfile({ ...BASE, fields: { [field]: "attacker-value" } as never })).rejects.toThrow(
      /can't be edited by a group leader/,
    );
    // rejected, not silently dropped — nothing is written at all
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("rejects the whole update when ONE field is disallowed (no partial write)", async () => {
    await expect(
      updateGroupMemberProfile({ ...BASE, fields: { phone: "555", role: "admin" } as never }),
    ).rejects.toThrow(/can't be edited/);
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockProfileSet).not.toHaveBeenCalled();
  });

  it("rejects an unknown field outright", async () => {
    await expect(updateGroupMemberProfile({ ...BASE, fields: { notAColumn: "x" } as never })).rejects.toThrow(
      /can't be edited by a group leader/,
    );
  });

  it("treats an explicit null as a real clear, but skips undefined", async () => {
    await updateGroupMemberProfile({ ...BASE, fields: { phone: null, tshirtSize: undefined } });

    const written = mockProfileSet.mock.calls[0][0];
    expect(written).toHaveProperty("phone", null);
    expect(written).not.toHaveProperty("tshirtSize");
  });

  it("writes nothing when no editable field is supplied", async () => {
    const result = await updateGroupMemberProfile({ ...BASE, fields: {} });

    expect(mockUpdate).not.toHaveBeenCalled();
    expect(result).toEqual({ groupId: "group-1", updatedProfileFields: [], updatedCampYearFields: [] });
  });

  it("writes profile and camp-year fields through the same transaction, profile first", async () => {
    await updateGroupMemberProfile({
      ...BASE,
      fields: { phone: "5551234567", arrivalDate: "2026-08-25" },
    });

    expect(mockTransaction).toHaveBeenCalledOnce();
    expect(mockProfileSet).toHaveBeenCalledWith(expect.objectContaining({ phone: "5551234567" }));
    // The profile update's locks come before the participation write's, so the seat release
    // inside writeParticipation is the last lock the transaction takes (no deferSeatRelease).
    expect(callOrder).toEqual(["txStart", "profileUpdate", "writeParticipation", "txEnd"]);
  });

  it("keeps the allowlists disjoint and free of any forbidden field", () => {
    const editable = new Set<string>([...LEADER_EDITABLE_PROFILE_FIELDS, ...LEADER_EDITABLE_CAMP_YEAR_FIELDS]);
    for (const forbidden of LEADER_FORBIDDEN_FIELDS) {
      expect(editable.has(forbidden)).toBe(false);
    }
    expect(editable.size).toBe(LEADER_EDITABLE_PROFILE_FIELDS.length + LEADER_EDITABLE_CAMP_YEAR_FIELDS.length);
  });
});

describe("updateGroupMemberProfile — participation scope (ADR-132)", () => {
  it("annual path: writes { year } and never calls the retired main-event sync", async () => {
    mockWriteParticipation.mockResolvedValue({
      annualYear: 2025,
      event: { status: "skipped", reason: "no_main_event" },
    });

    await expect(
      updateGroupMemberProfile({ ...BASE, scope: { year: 2025 }, fields: { departureDate: "2025-09-03" } }),
    ).resolves.toMatchObject({ updatedCampYearFields: ["departureDate"] });

    expect(mockWriteParticipation).toHaveBeenCalledExactlyOnceWith(
      mockTx,
      { orgId: "org-1", profileId: "member-1", scope: { year: 2025 } },
      { departureDate: "2025-09-03" },
      { create: false },
    );
    // writeParticipation owns the annual locks and the main-event mirror now.
    const src = readFileSync(resolve(import.meta.dirname, "member-groups-edit.ts"), "utf8");
    expect(src).not.toMatch(/main-event-sync|syncMainEventParticipation|lockAnnualYearRow/);
    expect(src).not.toMatch(/getActiveYear|upsertCampYear/);
  });

  it("event path: a leader's date edit goes through writeParticipation with the event scope", async () => {
    await updateGroupMemberProfile({ ...BASE, scope: EVENT, fields: { arrivalDate: "2026-08-25" } });

    const [tx, target, patch, options] = mockWriteParticipation.mock.calls[0] ?? [];
    expect(tx).toBe(mockTx);
    expect(target).toEqual({ orgId: "org-1", profileId: "member-1", scope: EVENT });
    expect(patch).toEqual({ arrivalDate: "2026-08-25" });
    // Release stays inline in writeParticipation: no defer flag, and never creating a participation.
    expect(options).toEqual({ create: false });
    expect(options).not.toHaveProperty("deferSeatRelease");
    expect(callOrder).toContain("txEnd");
  });

  it("passes only the camp-year fields the leader changed, never profile fields", async () => {
    await updateGroupMemberProfile({
      ...BASE,
      scope: EVENT,
      fields: { phone: "5551234567", tshirtSize: "L", arrivalDate: null, departureDate: undefined },
    });

    const patch = mockWriteParticipation.mock.calls[0]?.[2];
    expect(patch).toEqual({ arrivalDate: null });
  });

  it("event path: a target with no participation fails and rolls back the profile half", async () => {
    mockWriteParticipation.mockResolvedValue({
      annualYear: null,
      event: { status: "skipped", reason: "no_participation", eventId: "event-1" },
    });
    mockNameRows.push([{ name: "Jo Camper", firstName: "Jo", lastName: "Camper" }]);

    await expect(
      updateGroupMemberProfile({ ...BASE, scope: EVENT, fields: { phone: "555", arrivalDate: "2026-08-25" } }),
    ).rejects.toThrow("Jo Camper isn't registered for this event");

    // Thrown inside the transaction callback, so the transaction never commits.
    expect(callOrder).toEqual(["txStart", "profileUpdate"]);
    expect(mockAuditInsert).not.toHaveBeenCalled();
  });

  it("event path: a crafted edit of a cancelled participation fails and rolls back", async () => {
    // writeParticipation writes the row (it exists), but members and the dashboard treat a
    // cancelled participation as no registration, so the leader may not change its dates.
    mockStatusRows.push([{ status: "cancelled" }]);
    mockNameRows.push([{ name: "Jo Camper", firstName: "Jo", lastName: "Camper" }]);

    await expect(
      updateGroupMemberProfile({ ...BASE, scope: EVENT, fields: { phone: "555", arrivalDate: "2026-08-25" } }),
    ).rejects.toThrow("Jo Camper isn't registered for this event");

    // The check runs after the write, inside the transaction, so the write, any seat release
    // and the profile half all roll back together.
    expect(callOrder).toEqual(["txStart", "profileUpdate", "writeParticipation"]);
    expect(mockAuditInsert).not.toHaveBeenCalled();
  });

  it("event path: every member-visible status is editable", async () => {
    for (const status of ["pending", "confirmed", "waitlisted", "legacy_unknown"]) {
      mockStatusRows.push([{ status }]);
      await expect(
        updateGroupMemberProfile({ ...BASE, scope: EVENT, fields: { arrivalDate: "2026-08-25" } }),
      ).resolves.toMatchObject({ updatedCampYearFields: ["arrivalDate"] });
    }
  });

  it("annual path: never reads a participation status", async () => {
    mockStatusRows.push([{ status: "cancelled" }]);

    await updateGroupMemberProfile({ ...BASE, fields: { arrivalDate: "2026-08-25" } });

    expect(mockStatusRows).toHaveLength(1);
  });

  it("does not call writeParticipation for a profile-only edit, on either path", async () => {
    await updateGroupMemberProfile({ ...BASE, scope: EVENT, fields: { phone: "5551234567" } });
    await updateGroupMemberProfile({ ...BASE, fields: { phone: "5551234567" } });

    expect(mockWriteParticipation).not.toHaveBeenCalled();
  });

  it("refuses a leader's raw non-ISO date through the writer's date check and rolls back (playa-0i3qp.11.2.36)", async () => {
    // The action forwards trimmed form text unparsed; the writer's first step is the date check.
    const { assertParticipationDates } =
      await vi.importActual<typeof import("../participation/dates")>("../participation/dates");
    mockWriteParticipation.mockImplementationOnce(
      async (_tx: unknown, _target: unknown, patch: Record<string, unknown>) => assertParticipationDates(patch),
    );

    await expect(
      updateGroupMemberProfile({ ...BASE, fields: { arrivalDate: "2026-9-30", departureDate: "2026-10-02" } }),
    ).rejects.toThrow("Dates must be valid calendar days in YYYY-MM-DD form");
    expect(callOrder).not.toContain("txEnd");
  });

  it("fails the whole edit when the participation write throws", async () => {
    mockWriteParticipation.mockRejectedValue(new Error("write failed"));

    await expect(updateGroupMemberProfile({ ...BASE, fields: { arrivalDate: "2026-08-25" } })).rejects.toThrow(
      "write failed",
    );
    expect(callOrder).not.toContain("txEnd");
  });
});
