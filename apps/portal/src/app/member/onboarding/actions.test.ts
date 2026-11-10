import { beforeEach, describe, expect, it, vi } from "vitest";

const mockRequireOrgContext = vi.hoisted(() =>
  vi.fn().mockResolvedValue({
    orgId: "org-1",
    profileId: "user-123",
    userId: "user-123",
    supabaseUserId: "supabase-user-123",
    role: "member",
    email: "user@test.com",
  }),
);

// Mock next/cache
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

// Mock portal auth
vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: mockRequireOrgContext,
  requireAdminContext: mockRequireOrgContext,
}));

vi.mock("../../../lib/request-event-context", () => ({
  resolveRenderedEvent: vi.fn((_actor: unknown, renderedEventId: string | null) =>
    Promise.resolve(renderedEventId ? { id: renderedEventId, name: "Sample Event", status: "published" } : undefined),
  ),
}));

const { mockEventReadiness, mockEventDetails, mockSetEventAttendance, mockCompleteRequirement } = vi.hoisted(() => ({
  mockEventReadiness: vi.fn().mockResolvedValue({ campLogisticsEnabled: true }),
  mockEventDetails: vi.fn().mockResolvedValue(undefined),
  mockSetEventAttendance: vi.fn().mockResolvedValue(undefined),
  mockCompleteRequirement: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@playa-os/portal-data/members/event-readiness", () => ({
  getMemberEventReadiness: (...args: unknown[]) => mockEventReadiness(...args),
  updateMemberCampParticipationDetails: (...args: unknown[]) => mockEventDetails(...args),
  setMemberEventAttendance: (...args: unknown[]) => mockSetEventAttendance(...args),
  completeMemberEventRequirement: (...args: unknown[]) => mockCompleteRequirement(...args),
}));

const mockUpdateUser = vi.fn().mockResolvedValue({});
vi.mock("../../../lib/supabase-server", () => ({
  createServerSupabaseClient: vi.fn().mockResolvedValue({
    auth: {
      updateUser: (...args: unknown[]) => mockUpdateUser(...args),
    },
  }),
}));

// Mock contracts — use real implementations except for assertValidAttendanceResponse
vi.mock("@playa-os/portal-data/contracts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@playa-os/portal-data/contracts")>();
  return {
    ...actual,
    assertValidAttendanceResponse: vi.fn((response: string) => {
      if (!["attending", "not_attending", "undecided"].includes(response) || !response) {
        throw new Error(`Invalid attendance response: ${response}`);
      }
    }),
  };
});

// Mock withErrorHandling
vi.mock("@playa-os/portal-infra/errors", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@playa-os/portal-infra/errors")>();
  return {
    ...actual,
    withErrorHandling: vi.fn(async (fn: () => Promise<unknown>, _opts?: unknown) => {
      try {
        const data = await fn();
        return { success: true, data };
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : "Unknown error",
        };
      }
    }),
  };
});

// Mock logger
vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
}));

// Mock cache
vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: {
    memberProfile: vi.fn(),
    memberShelter: vi.fn(),
  },
}));

// Mock upsertCampYear
const mockUpsertCampYear = vi.fn().mockResolvedValue(undefined);
vi.mock("@playa-os/portal-data/queries/camp-years", () => ({
  upsertCampYear: (...args: unknown[]) => mockUpsertCampYear(...args),
}));

const mockGetActiveCampYear = vi.hoisted(() => vi.fn().mockResolvedValue(2026));
vi.mock("@playa-os/portal-data/queries/active-year", () => ({
  getActiveCampYear: (...args: unknown[]) => mockGetActiveCampYear(...args),
}));

const mockGetQuestionnaireDefinitions = vi.hoisted(() => vi.fn().mockResolvedValue([]));
vi.mock("@playa-os/portal-data/settings/questionnaire", () => ({
  getProfileQuestionnaireDefinitions: (...args: unknown[]) => mockGetQuestionnaireDefinitions(...args),
}));

// Mock fee calculator
const mockCalculateMemberFees = vi.fn().mockResolvedValue({
  feeTierId: "tier-rv-30",
  tierName: "rv_30amp",
  baseAmount: 150,
  discountAmount: 0,
  finalAmount: 150,
  pricingWindow: "early",
  discountCodeId: null,
});
const mockUpdateMemberFees = vi.fn().mockResolvedValue(undefined);
vi.mock("@playa-os/portal-data/services/fee-calculator", () => ({
  calculateMemberFees: (...args: unknown[]) => mockCalculateMemberFees(...args),
  updateMemberFees: (...args: unknown[]) => mockUpdateMemberFees(...args),
}));

// Drizzle mock helpers — use vi.hoisted so they're available inside vi.mock factories
const {
  mockUpdateWhere,
  mockInsertReturning,
  mockInsertValues,
  mockQueryFindFirst,
  mockQueryProfileFindFirst,
  mockUpdateSet,
  mockDb,
} = vi.hoisted(() => {
  const mockUpdateWhere = vi.fn();
  const mockInsertReturning = vi.fn().mockResolvedValue([{ id: "shelter-1" }]);
  const mockInsertValues = vi.fn().mockImplementation(() => ({
    returning: mockInsertReturning,
    onConflictDoUpdate: vi.fn(),
    onConflictDoNothing: vi.fn(),
  }));
  const mockQueryFindFirst = vi.fn().mockResolvedValue(null);
  const mockQueryAssignmentFindFirst = vi.fn().mockResolvedValue(null);
  const mockQueryAssignmentFindMany = vi.fn().mockResolvedValue([]);
  const mockQueryCampYearFindFirst = vi.fn().mockResolvedValue(null);
  const mockQueryProfileFindFirst = vi.fn().mockResolvedValue(null);
  const mockUpdateSet = vi.fn();

  const mockDb: Record<string, unknown> = {};
  Object.assign(mockDb, {
    update: () => ({
      set: (...args: unknown[]) => {
        mockUpdateSet(...args);
        return { where: (...whereArgs: unknown[]) => mockUpdateWhere(...whereArgs) };
      },
    }),
    insert: () => ({
      values: (...args: unknown[]) => mockInsertValues(...args),
      onConflictDoNothing: vi.fn(),
    }),
    select: () => {
      const builder = Object.assign(Promise.resolve([{ profileId: "payer-456" }]), {
        from: () => builder,
        where: () => builder,
      });
      return builder;
    },
    query: {
      shelters: { findFirst: (...args: unknown[]) => mockQueryFindFirst(...args) },
      campYears: { findFirst: (...args: unknown[]) => mockQueryCampYearFindFirst(...args) },
      shelterAssignments: {
        findFirst: (...args: unknown[]) => mockQueryAssignmentFindFirst(...args),
        findMany: (...args: unknown[]) => mockQueryAssignmentFindMany(...args),
      },
      profiles: { findFirst: (...args: unknown[]) => mockQueryProfileFindFirst(...args) },
      feeTiers: { findFirst: vi.fn().mockResolvedValue({ id: "tier-1" }) },
      feeAssignments: { findFirst: vi.fn().mockResolvedValue(null) },
    },
    transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(mockDb)),
  });

  return {
    mockUpdateWhere,
    mockInsertReturning,
    mockInsertValues,
    mockQueryFindFirst,
    mockQueryAssignmentFindFirst,
    mockQueryAssignmentFindMany,
    mockQueryCampYearFindFirst,
    mockQueryProfileFindFirst,
    mockUpdateSet,
    mockDb,
  };
});

vi.mock("@playa-os/db/client", () => ({ dbAdmin: mockDb }));

// Mock portal-data shelter social — requestShelterJoin is a thin adapter over it
const { mockRequestShelterJoinData, MockShelterSocialError } = vi.hoisted(() => {
  class MockShelterSocialError extends Error {
    constructor(
      public code: "not_found" | "forbidden" | "conflict" | "validation",
      message: string,
    ) {
      super(message);
    }
  }
  return { mockRequestShelterJoinData: vi.fn(), MockShelterSocialError };
});
vi.mock("@playa-os/portal-data/shelters/social", () => ({
  requestShelterJoin: (...args: unknown[]) => mockRequestShelterJoinData(...args),
  ShelterSocialError: MockShelterSocialError,
}));

// The shelter creates take the org, then the profiles, then the event (event-row-lock-order.md).
const { mockLockOrgKeyShare, mockLockShelterProfiles, mockAssertEventWritable } = vi.hoisted(() => ({
  mockLockOrgKeyShare: vi.fn().mockResolvedValue(undefined),
  mockLockShelterProfiles: vi.fn().mockResolvedValue(undefined),
  mockAssertEventWritable: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@playa-os/portal-data/participation/org-lock", () => ({
  lockOrgKeyShare: (...args: unknown[]) => mockLockOrgKeyShare(...args),
}));
vi.mock("@playa-os/portal-data/shelters/profile-lock", () => ({
  lockShelterProfiles: (...args: unknown[]) => mockLockShelterProfiles(...args),
}));
vi.mock("@playa-os/portal-data/org/event-writable", () => ({
  assertEventWritable: (...args: unknown[]) => mockAssertEventWritable(...args),
}));

import { EventReadOnlyError, type Result } from "@playa-os/portal-infra/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";

import {
  createRvShelterAndMarkWizardDone,
  createShelterAndMarkWizardDone,
  markShelterWizardDone,
  type RvShelterData,
  requestShelterJoin,
  setAttendanceResponse,
  setPasswordAndMarkDone,
  skipPasswordGate,
  updateQuestionnaire,
  updateRequiredFields,
} from "./actions";

/** The error of a failed Result; throws if it succeeded, so the assertion cannot pass vacuously. */
function errorOf(result: Result<unknown>): string {
  if (result.success) throw new Error("expected a failed Result");
  return result.error;
}

describe("updateQuestionnaire", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEventReadiness.mockResolvedValue({ campLogisticsEnabled: true });
    mockEventDetails.mockResolvedValue(undefined);
    mockGetQuestionnaireDefinitions.mockResolvedValue([]);
    mockGetActiveCampYear.mockResolvedValue(2026);
    mockQueryProfileFindFirst.mockResolvedValue({ customFields: {} });
    mockUpdateWhere.mockResolvedValue(undefined);
  });

  it("preserves stored values for conditional questions that become hidden", async () => {
    mockGetQuestionnaireDefinitions.mockResolvedValue([
      {
        key: "shelter",
        label: "Shelter",
        type: "select",
        options: [
          { value: "tent", label: "Tent" },
          { value: "rv", label: "RV" },
        ],
      },
      {
        key: "rv_details",
        label: "RV details",
        type: "text",
        visibleWhen: { key: "shelter", equals: "rv" },
      },
    ]);
    mockQueryProfileFindFirst.mockResolvedValue({ customFields: { unrelated: "keep", rv_details: "old" } });

    const result = await updateQuestionnaire("event-1", { shelter: "tent" });

    expect(result.success).toBe(true);
    expect(mockUpdateSet).toHaveBeenCalledWith({
      customFields: { unrelated: "keep", rv_details: "old", shelter: "tent" },
    });
  });

  it("keeps the existing event transport mode for an unsure answer", async () => {
    mockGetQuestionnaireDefinitions.mockResolvedValue([
      {
        key: "transport",
        label: "Transport",
        type: "select",
        target: "campYear.transportMode",
        options: [
          { value: "personal_vehicle", label: "Personal vehicle" },
          { value: "unsure", label: "Unsure" },
        ],
      },
    ]);

    const result = await updateQuestionnaire("event-1", { transport: "unsure" });

    expect(result.success).toBe(true);
    expect(mockEventDetails).not.toHaveBeenCalled();
  });

  it("does not demand a required transport answer when no event is selected", async () => {
    mockGetQuestionnaireDefinitions.mockResolvedValue([
      {
        key: "transport",
        label: "Transport",
        type: "select",
        required: true,
        target: "campYear.transportMode",
        options: [{ value: "personal_vehicle", label: "Personal vehicle" }],
      },
    ]);
    mockQueryProfileFindFirst.mockResolvedValue({ customFields: {} });

    // With no event there is nowhere to persist transport, so the question must not block submit.
    const result = await updateQuestionnaire(null, {});

    expect(result.success).toBe(true);
    expect(mockEventDetails).not.toHaveBeenCalled();
  });
});

describe("updateRequiredFields", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateWhere.mockResolvedValue(undefined);
  });

  it("stores null transport_mode when value is empty string", async () => {
    const result = await updateRequiredFields("event-1", {
      first_name: "Jane",
      last_name: "Doe",
      phone: "555-1234",
      emergency_contact_name: "John Doe",
      emergency_contact_phone: "555-5678",
      dietary_restrictions: [],
      tshirt_size: "M",
      transport_mode: "",
    });

    expect(result.success).toBe(true);
    expect(mockEventDetails).toHaveBeenCalledWith(
      expect.objectContaining({ eventId: "event-1", details: { transportMode: null } }),
    );
  });

  it("stores null transport_mode when value is 'unsure'", async () => {
    const result = await updateRequiredFields("event-1", {
      first_name: "Jane",
      last_name: "Doe",
      phone: "555-1234",
      emergency_contact_name: "John Doe",
      emergency_contact_phone: "555-5678",
      dietary_restrictions: [],
      tshirt_size: "M",
      transport_mode: "unsure",
    });

    expect(result.success).toBe(true);
    expect(mockEventDetails).toHaveBeenCalledWith(
      expect.objectContaining({ eventId: "event-1", details: { transportMode: null } }),
    );
  });

  it("updates profile fields and upserts camp year for authenticated user", { timeout: 15_000 }, async () => {
    const result = await updateRequiredFields("event-1", {
      first_name: "Jane",
      last_name: "Doe",
      phone: "555-1234",
      emergency_contact_name: "John Doe",
      emergency_contact_phone: "555-5678",
      dietary_restrictions: ["vegan"],
      tshirt_size: "M",
      transport_mode: "personal_vehicle",
    });

    expect(result.success).toBe(true);
    expect(mockUpdateWhere).toHaveBeenCalled();
    expect(mockEventDetails).toHaveBeenCalledWith(
      expect.objectContaining({ eventId: "event-1", details: { transportMode: "personal_vehicle" } }),
    );
  });

  it("returns error when user is not authenticated", async () => {
    mockRequireOrgContext.mockRejectedValueOnce(new Error("Not authenticated"));

    const result = await updateRequiredFields("event-1", {
      first_name: "Jane",
      last_name: "Doe",
      phone: "555-1234",
      emergency_contact_name: "John",
      emergency_contact_phone: "555-5678",
      dietary_restrictions: ["none"],
      tshirt_size: "S",
      transport_mode: "rv",
    });

    expect(result.success).toBe(false);
  });

  it("returns error when database update fails", async () => {
    mockUpdateWhere.mockRejectedValueOnce(new Error("DB error"));

    const result = await updateRequiredFields("event-1", {
      first_name: "Test",
      last_name: "User",
      phone: "555-0000",
      emergency_contact_name: "Contact",
      emergency_contact_phone: "555-1111",
      dietary_restrictions: ["gluten_free"],
      tshirt_size: "L",
      transport_mode: "burner_bus",
    });

    expect(result.success).toBe(false);
  });
});

describe("setAttendanceResponse", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("requires the event the gate rendered for", async () => {
    const result = await setAttendanceResponse(null, "attending");

    expect(result.success).toBe(false);
    expect(mockSetEventAttendance).not.toHaveBeenCalled();
  });

  it("writes attendance to the selected event participation", async () => {
    const result = await setAttendanceResponse("event-1", "attending");

    expect(result.success).toBe(true);
    expect(mockSetEventAttendance).toHaveBeenCalledWith({
      orgId: "org-1",
      eventId: "event-1",
      profileId: "user-123",
      attendanceResponse: "attending",
    });
  });

  it("returns error when user is not authenticated", async () => {
    mockRequireOrgContext.mockRejectedValueOnce(new Error("Not authenticated"));

    const result = await setAttendanceResponse("event-1", "attending");

    expect(result.success).toBe(false);
  });

  it("rejects invalid attendance response values", async () => {
    // biome-ignore lint/suspicious/noExplicitAny: intentionally testing invalid input
    const result = await setAttendanceResponse("event-1", "maybe" as unknown as any);

    expect(result.success).toBe(false);
    expect(mockSetEventAttendance).not.toHaveBeenCalled();
  });

  it("rejects empty string attendance response", async () => {
    // biome-ignore lint/suspicious/noExplicitAny: intentionally testing invalid input
    const result = await setAttendanceResponse("event-1", "" as unknown as any);

    expect(result.success).toBe(false);
    expect(mockSetEventAttendance).not.toHaveBeenCalled();
  });
});

describe("setPasswordAndMarkDone", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateWhere.mockResolvedValue(undefined);
    mockUpdateUser.mockResolvedValue({});
  });

  it("sets password via Supabase and marks onboarding done", async () => {
    const result = await setPasswordAndMarkDone("securepassword");

    expect(result.success).toBe(true);
    expect(mockUpdateUser).toHaveBeenCalledWith({ password: "securepassword" });
    expect(mockUpdateWhere).toHaveBeenCalled();
  });

  it("returns error when password is too short", async () => {
    const result = await setPasswordAndMarkDone("short");

    expect(result.success).toBe(false);
    expect(errorOf(result)).toMatch(/8 characters/);
    expect(mockUpdateUser).not.toHaveBeenCalled();
  });

  it("returns error when password is empty", async () => {
    const result = await setPasswordAndMarkDone("");

    expect(result.success).toBe(false);
    expect(mockUpdateUser).not.toHaveBeenCalled();
  });

  it("returns error when Supabase update fails", async () => {
    mockUpdateUser.mockResolvedValueOnce({ error: { message: "Supabase error" } });

    const result = await setPasswordAndMarkDone("securepassword");

    expect(result.success).toBe(false);
    expect(mockUpdateWhere).not.toHaveBeenCalled();
  });
});

describe("skipPasswordGate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateWhere.mockResolvedValue(undefined);
  });

  it("marks onboarding password done without setting a password", async () => {
    const result = await skipPasswordGate();

    expect(result.success).toBe(true);
    expect(mockUpdateWhere).toHaveBeenCalled();
    expect(mockUpdateUser).not.toHaveBeenCalled();
  });

  it("returns error when database update fails", async () => {
    mockUpdateWhere.mockRejectedValueOnce(new Error("DB error"));

    const result = await skipPasswordGate();

    expect(result.success).toBe(false);
  });
});

describe("markShelterWizardDone", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpsertCampYear.mockResolvedValue(undefined);
  });

  it("marks shelter readiness on the selected event participation", async () => {
    const result = await markShelterWizardDone("event-1");

    expect(result.success).toBe(true);
    expect(mockEventDetails).toHaveBeenCalledWith(
      expect.objectContaining({ eventId: "event-1", details: { shelterWizardDone: true } }),
    );
  });

  it("returns error when upsert fails", async () => {
    mockEventDetails.mockRejectedValueOnce(new Error("DB error"));

    const result = await markShelterWizardDone("event-1");

    expect(result.success).toBe(false);
  });
});

describe("createShelterAndMarkWizardDone", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInsertValues.mockImplementation(() => ({
      returning: mockInsertReturning,
      onConflictDoUpdate: vi.fn(),
      onConflictDoNothing: vi.fn(),
    }));
    mockInsertReturning.mockResolvedValue([{ id: "shelter-1" }]);
    mockQueryFindFirst.mockResolvedValue(null);
    mockUpsertCampYear.mockResolvedValue(undefined);
  });

  it("stores null name when name is empty string", async () => {
    const result = await createShelterAndMarkWizardDone("event-1", {
      shelterType: "tent",
      name: "",
      maxOccupants: 2,
    });

    expect(result.success).toBe(true);
    expect(mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({ name: null }));
  });

  it("creates shelter, owner assignment, and marks wizard done", async () => {
    const result = await createShelterAndMarkWizardDone("event-1", {
      shelterType: "tent",
      name: "Camp Cozy",
      maxOccupants: 3,
    });

    expect(result.success).toBe(true);
    expect(mockInsertReturning).toHaveBeenCalled();
    expect(mockInsertValues).toHaveBeenCalledTimes(2); // shelter + assignment
    expect(mockEventDetails).toHaveBeenCalledWith(
      expect.objectContaining({ eventId: "event-1", details: { shelterWizardDone: true } }),
    );
  });

  it("returns error when user already has a shelter this year", async () => {
    mockQueryFindFirst.mockResolvedValueOnce({ id: "existing-shelter" });

    const result = await createShelterAndMarkWizardDone("event-1", {
      shelterType: "tent",
      name: "Second Shelter",
      maxOccupants: 1,
    });

    expect(result.success).toBe(false);
    expect(errorOf(result)).toMatch(/already/i);
    expect(mockInsertReturning).not.toHaveBeenCalled();
  });

  it("returns error for RV shelter type", async () => {
    const result = await createShelterAndMarkWizardDone("event-1", {
      // biome-ignore lint/suspicious/noExplicitAny: intentionally testing invalid input
      shelterType: "rv" as any,
      name: "",
      maxOccupants: 1,
    });

    expect(result.success).toBe(false);
    expect(mockInsertReturning).not.toHaveBeenCalled();
  });

  it("requires description for 'other' type", async () => {
    const result = await createShelterAndMarkWizardDone("event-1", {
      shelterType: "other",
      name: "Mystery Shelter",
      maxOccupants: 1,
      shelterDescription: null,
    });

    expect(result.success).toBe(false);
    expect(mockInsertReturning).not.toHaveBeenCalled();
  });

  it("returns error when insert returns no shelter row", async () => {
    mockInsertReturning.mockResolvedValueOnce([]); // empty array → shelter is undefined

    const result = await createShelterAndMarkWizardDone("event-1", {
      shelterType: "tent",
      name: "Ghost Shelter",
      maxOccupants: 2,
    });

    expect(result.success).toBe(false);
    expect(errorOf(result)).toContain("not found");
  });

  it("locks the org, then the owner's profile, then the event, before any insert", async () => {
    const result = await createShelterAndMarkWizardDone("event-1", {
      shelterType: "tent",
      name: "Camp Cozy",
      maxOccupants: 3,
    });

    expect(result.success).toBe(true);
    expect(mockLockShelterProfiles).toHaveBeenCalledWith(mockDb, "org-1", ["user-123"]);
    expect(mockAssertEventWritable).toHaveBeenCalledWith(mockDb, "org-1", "event-1");
    const org = mockLockOrgKeyShare.mock.invocationCallOrder[0] ?? Infinity;
    const profiles = mockLockShelterProfiles.mock.invocationCallOrder[0] ?? Infinity;
    const event = mockAssertEventWritable.mock.invocationCallOrder[0] ?? Infinity;
    const insert = mockInsertValues.mock.invocationCallOrder[0] ?? -Infinity;
    expect(org).toBeLessThan(profiles);
    expect(profiles).toBeLessThan(event);
    expect(event).toBeLessThan(insert);
  });

  it("refuses an archived event before any insert", async () => {
    mockAssertEventWritable.mockRejectedValueOnce(new EventReadOnlyError("event-1"));

    const result = await createShelterAndMarkWizardDone("event-1", {
      shelterType: "tent",
      name: "Camp Cozy",
      maxOccupants: 3,
    });

    expect(result.success).toBe(false);
    expect(errorOf(result)).toBe(EventReadOnlyError.MESSAGE);
    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(mockEventDetails).not.toHaveBeenCalled();
  });

  it("still succeeds, unlogged, when the wizard flag is refused as EVENT_READ_ONLY", async () => {
    mockEventDetails.mockRejectedValueOnce(new EventReadOnlyError("event-1"));

    const result = await createShelterAndMarkWizardDone("event-1", {
      shelterType: "tent",
      name: "Camp Cozy",
      maxOccupants: 3,
    });

    expect(result.success).toBe(true);
    expect(mockInsertValues).toHaveBeenCalledTimes(2);
    expect(logError).not.toHaveBeenCalled();
  });

  it("logs a wizard-flag failure that is not EVENT_READ_ONLY and still succeeds", async () => {
    const failure = new Error("connection reset");
    mockEventDetails.mockRejectedValueOnce(failure);

    const result = await createShelterAndMarkWizardDone("event-1", {
      shelterType: "tent",
      name: "Camp Cozy",
      maxOccupants: 3,
    });

    expect(result.success).toBe(true);
    expect(logError).toHaveBeenCalledWith(
      failure,
      expect.objectContaining({ action: "createShelterAndMarkWizardDone.wizardDone" }),
    );
  });
});

describe("createRvShelterAndMarkWizardDone", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInsertValues.mockImplementation(() => ({
      returning: mockInsertReturning,
      onConflictDoUpdate: vi.fn(),
      onConflictDoNothing: vi.fn(),
    }));
    mockInsertReturning.mockResolvedValue([{ id: "shelter-rv-1" }]);
    mockQueryFindFirst.mockResolvedValue(null);
    mockUpsertCampYear.mockResolvedValue(undefined);
  });

  it("stores null name for RV shelter when name is empty string", async () => {
    const result = await createRvShelterAndMarkWizardDone("event-1", {
      shelterType: "rv",
      name: "",
      rvLengthFt: 25,
      rvAmperage: 30,
      maxOccupants: 2,
      rvDuesPayerUserId: null,
      mateUserIds: [],
    });

    expect(result.success).toBe(true);
    expect(mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({ name: null }));
  });

  it("creates RV shelter, owner assignment, calculates fees, and marks wizard done", async () => {
    const result = await createRvShelterAndMarkWizardDone("event-1", {
      shelterType: "rv",
      name: "Big Blue",
      rvLengthFt: 25,
      rvAmperage: 30,
      maxOccupants: 2,
      rvDuesPayerUserId: null,
      mateUserIds: [],
    });

    expect(result.success).toBe(true);
    expect(mockInsertReturning).toHaveBeenCalled();
    expect(mockInsertValues).toHaveBeenCalledTimes(3); // shelter + owner assignment + event add-on fee
    // Fee calculation for owner (self-paying)
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({ eventId: "event-1", feeType: "addon", userId: "user-123" }),
    );
    expect(mockEventDetails).toHaveBeenCalledWith(
      expect.objectContaining({ eventId: "event-1", details: { shelterWizardDone: true } }),
    );
  });

  it("rejects an unconfirmed third-party fee payer", async () => {
    const result = await createRvShelterAndMarkWizardDone("event-1", {
      shelterType: "rv",
      name: "Rolling Home",
      rvLengthFt: 30,
      rvAmperage: 50,
      maxOccupants: 4,
      rvDuesPayerUserId: "payer-456",
      mateUserIds: [],
    });

    expect(result.success).toBe(false);
    expect(errorOf(result)).toMatch(/create your rv shelter first/i);
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("rejects adding another participant before they accept an invitation", async () => {
    const result = await createRvShelterAndMarkWizardDone("event-1", {
      shelterType: "rv",
      name: "Rolling Home",
      rvLengthFt: 30,
      rvAmperage: 50,
      maxOccupants: 4,
      rvDuesPayerUserId: "mate-789",
      mateUserIds: ["mate-789"],
    });

    expect(result.success).toBe(false);
    expect(errorOf(result)).toMatch(/accept an invitation/i);
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("returns error for non-RV shelter type", async () => {
    const result = await createRvShelterAndMarkWizardDone("event-1", {
      // biome-ignore lint/suspicious/noExplicitAny: intentionally testing invalid input
      shelterType: "tent" as any,
      name: "",
      rvLengthFt: null,
      rvAmperage: 30,
      maxOccupants: 1,
      rvDuesPayerUserId: null,
      mateUserIds: [],
    });

    expect(result.success).toBe(false);
    expect(mockInsertReturning).not.toHaveBeenCalled();
  });

  it("returns error when user already has a shelter this year", async () => {
    mockQueryFindFirst.mockResolvedValueOnce({ id: "existing-shelter" });

    const result = await createRvShelterAndMarkWizardDone("event-1", {
      shelterType: "rv",
      name: "Duplicate",
      rvLengthFt: null,
      rvAmperage: 30,
      maxOccupants: 1,
      rvDuesPayerUserId: null,
      mateUserIds: [],
    });

    expect(result.success).toBe(false);
    expect(errorOf(result)).toMatch(/already/i);
    expect(mockInsertReturning).not.toHaveBeenCalled();
  });

  it("returns error when mates exceed max occupants", async () => {
    const result = await createRvShelterAndMarkWizardDone("event-1", {
      shelterType: "rv",
      name: "Tiny RV",
      rvLengthFt: null,
      rvAmperage: 30,
      maxOccupants: 2,
      rvDuesPayerUserId: null,
      mateUserIds: ["mate-1", "mate-2"], // 1 owner + 2 mates = 3 > maxOccupants of 2
    });

    expect(result.success).toBe(false);
    expect(errorOf(result)).toMatch(/too many occupants/i);
    expect(mockInsertReturning).not.toHaveBeenCalled();
  });

  it("returns error for invalid amperage", async () => {
    const result = await createRvShelterAndMarkWizardDone("event-1", {
      shelterType: "rv",
      name: "",
      rvLengthFt: null,
      // biome-ignore lint/suspicious/noExplicitAny: intentionally testing invalid input
      rvAmperage: 40 as any,
      maxOccupants: 1,
      rvDuesPayerUserId: null,
      mateUserIds: [],
    });

    expect(result.success).toBe(false);
    expect(mockInsertReturning).not.toHaveBeenCalled();
  });

  it("returns error when RV insert returns no shelter row", async () => {
    mockInsertReturning.mockResolvedValueOnce([]); // empty array → shelter is undefined

    const result = await createRvShelterAndMarkWizardDone("event-1", {
      shelterType: "rv",
      name: "Ghost RV",
      rvLengthFt: 25,
      rvAmperage: 30,
      maxOccupants: 2,
      rvDuesPayerUserId: null,
      mateUserIds: [],
    });

    expect(result.success).toBe(false);
    expect(errorOf(result)).toContain("not found");
  });

  const rvData: RvShelterData = {
    shelterType: "rv",
    name: "Big Blue",
    rvLengthFt: 25,
    rvAmperage: 30,
    maxOccupants: 2,
    rvDuesPayerUserId: null,
    mateUserIds: [],
  };

  it("locks the org, then the owner and payer profiles, then the event, before any insert", async () => {
    const result = await createRvShelterAndMarkWizardDone("event-1", rvData);

    expect(result.success).toBe(true);
    // The self-paying owner is passed twice; lockShelterProfiles dedupes and sorts.
    expect(mockLockShelterProfiles).toHaveBeenCalledWith(mockDb, "org-1", ["user-123", "user-123"]);
    expect(mockAssertEventWritable).toHaveBeenCalledWith(mockDb, "org-1", "event-1");
    const org = mockLockOrgKeyShare.mock.invocationCallOrder[0] ?? Infinity;
    const profiles = mockLockShelterProfiles.mock.invocationCallOrder[0] ?? Infinity;
    const event = mockAssertEventWritable.mock.invocationCallOrder[0] ?? Infinity;
    const insert = mockInsertValues.mock.invocationCallOrder[0] ?? -Infinity;
    expect(org).toBeLessThan(profiles);
    expect(profiles).toBeLessThan(event);
    expect(event).toBeLessThan(insert);
  });

  it("refuses an archived event before any insert", async () => {
    mockAssertEventWritable.mockRejectedValueOnce(new EventReadOnlyError("event-1"));

    const result = await createRvShelterAndMarkWizardDone("event-1", rvData);

    expect(result.success).toBe(false);
    expect(errorOf(result)).toBe(EventReadOnlyError.MESSAGE);
    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(mockEventDetails).not.toHaveBeenCalled();
  });

  it("still succeeds, unlogged, when the wizard flag is refused as EVENT_READ_ONLY", async () => {
    mockEventDetails.mockRejectedValueOnce(new EventReadOnlyError("event-1"));

    const result = await createRvShelterAndMarkWizardDone("event-1", rvData);

    expect(result.success).toBe(true);
    expect(mockInsertValues).toHaveBeenCalledTimes(3);
    expect(logError).not.toHaveBeenCalled();
  });
});

describe("requestShelterJoin", () => {
  const SHELTER_ID = "shelter-abc";

  beforeEach(() => {
    vi.clearAllMocks();
    mockRequestShelterJoinData.mockReset();
    mockRequestShelterJoinData.mockResolvedValue({ id: "assignment-1" });
  });

  // Regression (PR #2132): the old inline action signed links with the legacy shelter-invite token,
  // which /confirm/shelter/[token] cannot verify. It must delegate to portal-data, which signs the
  // join token that page verifies.
  it("delegates to portal-data with the org context and shelter id", async () => {
    const result = await requestShelterJoin("event-1", SHELTER_ID);

    expect(result.success).toBe(true);
    expect(mockRequestShelterJoinData).toHaveBeenCalledTimes(1);
    expect(mockRequestShelterJoinData).toHaveBeenCalledWith({
      orgId: "org-1",
      userId: "user-123",
      shelterId: SHELTER_ID,
      eventId: "event-1",
    });
  });

  it("does no Drizzle work of its own", async () => {
    await requestShelterJoin("event-1", SHELTER_ID);

    expect(mockQueryFindFirst).not.toHaveBeenCalled();
    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(mockUpsertCampYear).not.toHaveBeenCalled();
  });

  it("invalidates the member profile on success", async () => {
    const { invalidate } = await import("@playa-os/portal-infra/cache");

    await requestShelterJoin("event-1", SHELTER_ID);

    expect(invalidate.memberProfile).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["not_found", "Shelter owner not found", "NotFoundError", "Shelter owner not found"],
    ["validation", "Cannot join your own shelter", "ValidationError", "Cannot join your own shelter"],
    ["conflict", "Shelter is at capacity", "ConflictError", "Shelter is at capacity"],
    ["forbidden", "Only the owner can invite members", "ForbiddenError", "Only the owner can invite members"],
  ] as const)("maps ShelterSocialError %s to %s", async (code, message, errorName, expected) => {
    const errors = await import("@playa-os/portal-infra/errors");
    const { withErrorHandling } = errors;
    mockRequestShelterJoinData.mockRejectedValue(new MockShelterSocialError(code, message));

    let thrown: unknown;
    vi.mocked(withErrorHandling).mockImplementationOnce(async (fn) => {
      try {
        await fn();
      } catch (error) {
        thrown = error;
      }
      return { success: false, error: "x" } as never;
    });

    await requestShelterJoin("event-1", SHELTER_ID);

    expect(thrown).toBeInstanceOf(errors[errorName]);
    expect((thrown as Error).message).toBe(expected);
  });

  it("surfaces the mapped message and skips invalidation on failure", async () => {
    const { invalidate } = await import("@playa-os/portal-infra/cache");
    mockRequestShelterJoinData.mockRejectedValue(new MockShelterSocialError("conflict", "Shelter is at capacity"));

    const result = await requestShelterJoin("event-1", SHELTER_ID);

    expect(result.success).toBe(false);
    expect(errorOf(result)).toBe("Shelter is at capacity");
    expect(invalidate.memberProfile).not.toHaveBeenCalled();
  });

  it("passes non-domain errors through unchanged", async () => {
    mockRequestShelterJoinData.mockRejectedValue(new Error("Failed to send shelter confirmation email"));

    const result = await requestShelterJoin("event-1", SHELTER_ID);

    expect(result.success).toBe(false);
    expect(errorOf(result)).toBe("Failed to send shelter confirmation email");
  });
});
