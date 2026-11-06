import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockAssertLeads,
  mockGetActiveYear,
  mockUpdate,
  mockProfileSet,
  mockUpsertCampYear,
  mockTransaction,
  mockTx,
  mockFindCampYear,
  mockSyncMainEvent,
  callOrder,
} = vi.hoisted(() => {
  const mockUpdate = vi.fn();
  const mockProfileSet = vi.fn();
  const mockFindCampYear = vi.fn();
  const mockTx = {
    update: (table: { __table?: string }) => {
      mockUpdate(table.__table);
      return {
        set: (values: unknown) => {
          mockProfileSet(values);
          return { where: () => Promise.resolve(undefined) };
        },
      };
    },
  };

  return {
    mockAssertLeads: vi.fn(),
    mockGetActiveYear: vi.fn(),
    mockUpdate,
    mockProfileSet,
    mockUpsertCampYear: vi.fn(),
    mockTransaction: vi.fn(),
    mockTx,
    mockFindCampYear,
    mockSyncMainEvent: vi.fn(),
    callOrder: [] as string[],
  };
});

vi.mock("@playa-os/db/schema", () => ({
  profiles: { __table: "profiles", id: "profiles.id", orgId: "profiles.org_id" },
  profileEditLogs: { __table: "profile_edit_logs" },
  memberCampYears: {
    __table: "member_camp_years",
    userId: "mcy.user_id",
    orgId: "mcy.org_id",
    year: "mcy.year",
  },
}));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    update: mockTx.update,
    transaction: (callback: (tx: typeof mockTx) => Promise<unknown>) => mockTransaction(callback),
    insert: () => ({ values: () => Promise.resolve(undefined) }),
  },
}));
vi.mock("@playa-os/portal-infra/errors", () => ({
  ValidationError: class ValidationError extends Error {},
  ForbiddenError: class ForbiddenError extends Error {},
}));
vi.mock("./member-groups", () => ({ assertLeadsGroupContaining: mockAssertLeads }));
vi.mock("./active-year", () => ({ getActiveYear: mockGetActiveYear }));
vi.mock("./camp-years", () => ({ upsertCampYear: mockUpsertCampYear }));
vi.mock("../members/main-event-sync", () => ({
  syncMainEventParticipation: mockSyncMainEvent,
  lockAnnualYearRow: mockFindCampYear,
}));

import {
  LEADER_EDITABLE_CAMP_YEAR_FIELDS,
  LEADER_EDITABLE_PROFILE_FIELDS,
  LEADER_FORBIDDEN_FIELDS,
  updateGroupMemberProfile,
} from "./member-groups-edit";

const BASE = { leaderProfileId: "leader-1", targetProfileId: "member-1", orgId: "org-1" };
const BEFORE_ROW = {
  attendanceResponse: "attending",
  arrivalDate: "2026-08-20",
  departureDate: "2026-09-01",
  wantsBikeRental: true,
  bikeTypePreference: "ebike",
  updatedAt: "2026-06-01T00:00:00.000Z",
};

beforeEach(() => {
  vi.clearAllMocks();
  mockAssertLeads.mockResolvedValue("group-1");
  mockGetActiveYear.mockResolvedValue({ year: 2026 });
  callOrder.length = 0;
  mockFindCampYear.mockReset();
  mockFindCampYear.mockImplementation(async () => {
    callOrder.push("readBefore");
    return BEFORE_ROW;
  });
  mockUpsertCampYear.mockImplementation(async () => {
    callOrder.push("upsert");
  });
  mockSyncMainEvent.mockImplementation(async () => {
    callOrder.push("sync");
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

  it("routes arrival/departure to the camp-year row, year-scoped from camp data", async () => {
    const result = await updateGroupMemberProfile({
      ...BASE,
      fields: { arrivalDate: "2026-08-25", departureDate: "2026-09-02" },
    });

    expect(mockUpsertCampYear).toHaveBeenCalledWith(
      "member-1",
      2026,
      "org-1",
      {
        arrivalDate: "2026-08-25",
        departureDate: "2026-09-02",
      },
      mockTx,
    );
    expect(mockGetActiveYear).toHaveBeenCalledWith("org-1");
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

  it("fails clearly when a camp-year field is set with no active year", async () => {
    mockGetActiveYear.mockResolvedValue(null);

    await expect(updateGroupMemberProfile({ ...BASE, fields: { arrivalDate: "2026-08-25" } })).rejects.toThrow(
      /No active camp year/,
    );
  });

  it("UPSERTS the camp year so a freshly ingested member's dates aren't silently dropped", async () => {
    // Slice 2 ingest creates a profile + membership but NO camp-year row. A bare UPDATE would
    // match zero rows and discard the edit while still reporting success.
    const result = await updateGroupMemberProfile({ ...BASE, fields: { arrivalDate: "2026-08-25" } });

    expect(mockUpsertCampYear).toHaveBeenCalledWith("member-1", 2026, "org-1", { arrivalDate: "2026-08-25" }, mockTx);
    // never a bare UPDATE against member_camp_years
    expect(mockUpdate).not.toHaveBeenCalledWith("member_camp_years");
    expect(result.updatedCampYearFields).toEqual(["arrivalDate"]);
  });

  it("writes NOTHING when camp-year fields are present but no active year exists", async () => {
    // Regression: the year used to be resolved lazily BETWEEN the two writes, so a request
    // carrying both profile and camp-year fields persisted the profile half and then threw —
    // a partial cross-table write on a path the caller is told was rejected.
    mockGetActiveYear.mockResolvedValue(null);

    await expect(
      updateGroupMemberProfile({ ...BASE, fields: { phone: "5551234567", arrivalDate: "2026-08-25" } }),
    ).rejects.toThrow(/No active camp year/);

    expect(mockProfileSet).not.toHaveBeenCalled();
    expect(mockUpsertCampYear).not.toHaveBeenCalled();
  });

  it("writes profile and camp-year fields through the same transaction", async () => {
    await updateGroupMemberProfile({
      ...BASE,
      fields: { phone: "5551234567", arrivalDate: "2026-08-25" },
    });

    expect(mockTransaction).toHaveBeenCalledOnce();
    expect(mockProfileSet).toHaveBeenCalledWith(expect.objectContaining({ phone: "5551234567" }));
    expect(mockUpsertCampYear).toHaveBeenCalledWith("member-1", 2026, "org-1", { arrivalDate: "2026-08-25" }, mockTx);
  });

  it("keeps the allowlists disjoint and free of any forbidden field", () => {
    const editable = new Set<string>([...LEADER_EDITABLE_PROFILE_FIELDS, ...LEADER_EDITABLE_CAMP_YEAR_FIELDS]);
    for (const forbidden of LEADER_FORBIDDEN_FIELDS) {
      expect(editable.has(forbidden)).toBe(false);
    }
    expect(editable.size).toBe(LEADER_EDITABLE_PROFILE_FIELDS.length + LEADER_EDITABLE_CAMP_YEAR_FIELDS.length);
  });
});

describe("updateGroupMemberProfile — main-event sync (playa-0i3qp.25)", () => {
  it("reads the pre-edit row, upserts, then syncs the main event inside the transaction", async () => {
    await updateGroupMemberProfile({
      ...BASE,
      fields: { arrivalDate: "2026-08-25", departureDate: "2026-09-02" },
    });

    expect(callOrder).toEqual(["txStart", "readBefore", "upsert", "sync", "txEnd"]);
    // The baseline row is locked, so it matches what the upsert overwrites under concurrent edits.
    expect(mockFindCampYear).toHaveBeenCalledWith(mockTx, "org-1", "member-1", 2026);
    expect(mockSyncMainEvent).toHaveBeenCalledWith(
      mockTx,
      "org-1",
      "member-1",
      2026,
      { arrivalDate: "2026-08-25", departureDate: "2026-09-02" },
      BEFORE_ROW,
      { arrivalDate: "2026-08-25", departureDate: "2026-09-02" },
    );
  });

  it("targets the explicitly requested year, not the active one", async () => {
    await updateGroupMemberProfile({ ...BASE, year: 2025, fields: { departureDate: "2025-09-03" } });

    expect(mockGetActiveYear).not.toHaveBeenCalled();
    expect(mockSyncMainEvent).toHaveBeenCalledWith(
      mockTx,
      "org-1",
      "member-1",
      2025,
      { departureDate: "2025-09-03" },
      BEFORE_ROW,
      { departureDate: "2025-09-03" },
    );
  });

  it("passes only the camp-year fields the leader changed, never profile fields", async () => {
    await updateGroupMemberProfile({
      ...BASE,
      fields: { phone: "5551234567", tshirtSize: "L", arrivalDate: null, departureDate: undefined },
    });

    const patch = mockSyncMainEvent.mock.calls[0]?.[4];
    expect(patch).toEqual({ arrivalDate: null });
    expect(Object.keys(patch ?? {})).toEqual(["arrivalDate"]);
  });

  it("passes undefined as the pre-edit row when the member has no camp-year row yet", async () => {
    mockFindCampYear.mockResolvedValue(undefined);

    await updateGroupMemberProfile({ ...BASE, fields: { arrivalDate: "2026-08-25" } });

    expect(mockSyncMainEvent).toHaveBeenCalledWith(
      mockTx,
      "org-1",
      "member-1",
      2026,
      { arrivalDate: "2026-08-25" },
      undefined,
      { arrivalDate: "2026-08-25" },
    );
  });

  it("does not read or sync the camp year for a profile-only edit", async () => {
    await updateGroupMemberProfile({ ...BASE, fields: { phone: "5551234567" } });

    expect(mockFindCampYear).not.toHaveBeenCalled();
    expect(mockSyncMainEvent).not.toHaveBeenCalled();
  });

  it("fails the whole edit when the sync throws, so the annual write rolls back with it", async () => {
    mockSyncMainEvent.mockRejectedValue(new Error("sync failed"));

    await expect(updateGroupMemberProfile({ ...BASE, fields: { arrivalDate: "2026-08-25" } })).rejects.toThrow(
      "sync failed",
    );
    expect(callOrder).not.toContain("txEnd");
  });
});
