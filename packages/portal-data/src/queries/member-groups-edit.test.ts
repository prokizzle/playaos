import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockAssertLeads, mockGetActiveYear, mockUpdate, mockProfileSet, mockUpsertCampYear, mockTransaction, mockTx } =
  vi.hoisted(() => {
    const mockUpdate = vi.fn();
    const mockProfileSet = vi.fn();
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

import {
  LEADER_EDITABLE_CAMP_YEAR_FIELDS,
  LEADER_EDITABLE_PROFILE_FIELDS,
  LEADER_FORBIDDEN_FIELDS,
  updateGroupMemberProfile,
} from "./member-groups-edit";

const BASE = { leaderProfileId: "leader-1", targetProfileId: "member-1", orgId: "org-1" };

beforeEach(() => {
  vi.clearAllMocks();
  mockAssertLeads.mockResolvedValue("group-1");
  mockGetActiveYear.mockResolvedValue({ year: 2026 });
  mockTransaction.mockImplementation((callback: (tx: typeof mockTx) => Promise<unknown>) => callback(mockTx));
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
