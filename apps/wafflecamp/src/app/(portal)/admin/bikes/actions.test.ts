// The facade lazily imports this module on first checkout. Load it during collection so
// cold transforms on a busy CI runner do not consume the first test's execution timeout.
import "@/lib/playaos/domains/bikes-legacy-writes";

vi.mock("@/lib/playaos/request", () => ({
  requirePlayaosMember: async () => {
    const { requireAuth } = await import("@/lib/errors/helpers");
    const user = await requireAuth();
    const { buildAdminBikeOperations } = await import("@/lib/playaos/domains/bikes-admin");
    return {
      member: { id: user.id, role: "admin" },
      domains: {
        bikes: buildAdminBikeOperations(() => {
          throw new Error("legacy");
        }, "legacy"),
      },
    };
  },
}));

import { beforeEach, describe, expect, it, type Mock, vi } from "vitest";

const mockFrom = vi.fn();
const mockUpdate = vi.fn();
const mockEq = vi.fn();
const mockSelect = vi.fn();
const mockMaybeSingle = vi.fn();
const mockInsert = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(() =>
    Promise.resolve({
      from: mockFrom,
    }),
  ),
}));

vi.mock("@/lib/errors/helpers", () => ({
  requireAuth: vi.fn(() => Promise.resolve({ id: "admin-1" })),
}));

vi.mock("@/lib/queries", () => ({
  requireAdminProfile: vi.fn(() => Promise.resolve({ role: "admin" })),
}));

vi.mock("@/lib/cache", () => ({
  invalidate: {
    adminBikes: vi.fn(),
    memberBikes: vi.fn(),
    bikeInterest: vi.fn(),
  },
}));

vi.mock("@/lib/email/client", () => ({
  sendEmail: vi.fn().mockResolvedValue({ success: true }),
}));

vi.mock("./bike-interest-nudge-email", () => ({
  BikeInterestNudgeEmail: vi.fn(() => null),
}));

vi.mock("@/lib/analytics", () => ({
  EVENTS: {
    MANUAL_PAYMENT_RECORDED: "Manual Payment Recorded",
    BIKE_ADDED_TO_INVENTORY: "Bike Added to Inventory",
    BIKE_CHECKED_OUT: "Bike Checked Out",
    BIKE_RETURNED: "Bike Returned",
  },
  track: vi.fn(),
}));

vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
}));

import { track } from "@/lib/analytics";
import { invalidate } from "@/lib/cache";
import { sendEmail } from "@/lib/email/client";
import { ForbiddenError } from "@/lib/errors/errors";
import { requireAdminProfile } from "@/lib/queries";
import type { AdminProfileRow } from "@/lib/queries/profiles";

import {
  addBikeToInventory,
  checkoutBike,
  markBikeRentalPaid,
  nudgeUnansweredBikeInterest,
  returnBike,
  updateBikeStatus,
  updateRentalStatus,
} from "./actions";

const mockRequireAdminProfile = vi.mocked(requireAdminProfile);
const ADMIN_PROFILE: AdminProfileRow = { id: "admin-1", role: "admin", status: "active" };

function setupUpdateChain(result: unknown) {
  const chain = {
    update: mockUpdate,
    insert: mockInsert,
    eq: mockEq,
    select: mockSelect,
    maybeSingle: mockMaybeSingle,
  };

  mockFrom.mockReturnValue(chain);
  mockUpdate.mockReturnValue(chain);
  mockEq.mockReturnValue(chain);
  mockSelect.mockReturnValue(chain);
  mockMaybeSingle.mockResolvedValue(result);
}

function makeSingleSelectChain(result: unknown) {
  const chain = {
    select: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    single: vi.fn(() => Promise.resolve(result)),
  };
  return chain;
}

function makeUpdateSelectSingleChain(result: unknown) {
  const chain = {
    update: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    select: vi.fn(() => chain),
    single: vi.fn(() => Promise.resolve(result)),
  };
  return chain;
}

function makeSimpleUpdateChain(result: unknown) {
  const updateResult = {
    eq: vi.fn(() => Promise.resolve(result)),
  };
  return {
    update: vi.fn(() => updateResult),
    updateResult,
  };
}

describe("checkoutBike", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminProfile.mockResolvedValue(ADMIN_PROFILE);
  });

  it("checks out an available bike and tracks the assignment", async () => {
    const rentalChain = makeSingleSelectChain({
      data: {
        member_id: "member-1",
        status: "reserved",
        waiver_signed_at: "2026-01-01T00:00:00.000Z",
        deposit_paid: true,
      },
      error: null,
    });
    const bikeChain = makeSingleSelectChain({ data: { status: "available" }, error: null });
    const inventoryUpdateChain = makeUpdateSelectSingleChain({ data: { status: "rented" }, error: null });
    const rentalUpdateChain = makeUpdateSelectSingleChain({ data: { status: "checked_out" }, error: null });

    mockFrom.mockImplementation((table: string) => {
      if (table === "bike_inventory") {
        return {
          select: bikeChain.select,
          update: inventoryUpdateChain.update,
        };
      }
      if (table === "bike_rentals") {
        return {
          select: rentalChain.select,
          update: rentalUpdateChain.update,
        };
      }
      throw new Error(`Unexpected table: ${table}`);
    });

    const result = await checkoutBike("rental-1", "bike-1");

    expect(result.success).toBe(true);
    expect(inventoryUpdateChain.update).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "rented",
        current_renter_id: "member-1",
      }),
    );
    expect(rentalUpdateChain.update).toHaveBeenCalledWith(
      expect.objectContaining({
        bike_id: "bike-1",
        status: "checked_out",
        checked_out_by: "admin-1",
      }),
    );
    expect(invalidate.adminBikes).toHaveBeenCalled();
    expect(track).toHaveBeenCalledWith("admin-1", "Bike Checked Out", {
      rentalId: "rental-1",
      bikeInventoryId: "bike-1",
    });
  });

  it("returns a database error when the rental lookup fails", async () => {
    const rentalChain = makeSingleSelectChain({ data: null, error: { code: "42501", message: "permission denied" } });
    const bikeChain = makeSingleSelectChain({ data: { status: "available" }, error: null });
    mockFrom.mockImplementation((table: string) => {
      if (table === "bike_rentals") return rentalChain;
      if (table === "bike_inventory") return bikeChain;
      throw new Error(`Unexpected table: ${table}`);
    });

    const result = await checkoutBike("rental-1", "bike-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("DATABASE");
    expect(invalidate.adminBikes).not.toHaveBeenCalled();
    expect(track).not.toHaveBeenCalled();
  });

  it("returns not found only for missing rental rows", async () => {
    const rentalChain = makeSingleSelectChain({ data: null, error: { code: "PGRST116", message: "No rows" } });
    const bikeChain = makeSingleSelectChain({ data: { status: "available" }, error: null });
    mockFrom.mockImplementation((table: string) => {
      if (table === "bike_rentals") return rentalChain;
      if (table === "bike_inventory") return bikeChain;
      throw new Error(`Unexpected table: ${table}`);
    });

    const result = await checkoutBike("rental-1", "bike-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("NOT_FOUND");
    expect(invalidate.adminBikes).not.toHaveBeenCalled();
  });
});

describe("markBikeRentalPaid", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminProfile.mockResolvedValue(ADMIN_PROFILE);
  });

  it("marks a pending bike rental paid and stores the confirmation number", async () => {
    setupUpdateChain({ data: { id: "rental-1" }, error: null });

    const result = await markBikeRentalPaid("rental-1", "  GB-12345  ");

    expect(result.success).toBe(true);
    expect(mockFrom).toHaveBeenCalledWith("bike_rentals");
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "reserved",
        deposit_paid: true,
        payment_transaction_id: "manual:GB-12345",
      }),
    );
    expect(mockEq).toHaveBeenCalledWith("id", "rental-1");
    expect(mockEq).toHaveBeenCalledWith("status", "pending_payment");
    expect(invalidate.adminBikes).toHaveBeenCalled();
    expect(invalidate.memberBikes).toHaveBeenCalled();
    expect(track).toHaveBeenCalledWith("admin-1", "Manual Payment Recorded", {
      paymentType: "bike_deposit",
      rentalId: "rental-1",
    });
  });

  it("returns not found when the rental is no longer pending payment", async () => {
    setupUpdateChain({ data: null, error: null });

    const result = await markBikeRentalPaid("rental-1", "GB-12345");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("NOT_FOUND");
    expect(invalidate.adminBikes).not.toHaveBeenCalled();
    expect(invalidate.memberBikes).not.toHaveBeenCalled();
  });

  it("rejects a blank confirmation number before updating", async () => {
    const result = await markBikeRentalPaid("rental-1", "   ");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("VALIDATION");
    expect(mockFrom).not.toHaveBeenCalled();
    expect(invalidate.adminBikes).not.toHaveBeenCalled();
  });

  it("rejects a blank rental id before updating", async () => {
    const result = await markBikeRentalPaid("   ", "GB-12345");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("VALIDATION");
    expect(mockFrom).not.toHaveBeenCalled();
    expect(invalidate.adminBikes).not.toHaveBeenCalled();
  });

  it("returns a database error when the paid update fails", async () => {
    setupUpdateChain({ data: null, error: { code: "42501", message: "permission denied" } });

    const result = await markBikeRentalPaid("rental-1", "GB-12345");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("DATABASE");
    expect(invalidate.adminBikes).not.toHaveBeenCalled();
    expect(track).not.toHaveBeenCalled();
  });
});

describe("returnBike", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns a checked-out bike and records the deposit outcome", async () => {
    const rentalLookupChain = makeSingleSelectChain({
      data: { bike_id: "bike-1", status: "checked_out" },
      error: null,
    });
    const inventoryUpdateChain = makeUpdateSelectSingleChain({ data: { status: "available" }, error: null });
    const rentalUpdateChain = makeUpdateSelectSingleChain({ data: { status: "returned" }, error: null });

    mockFrom.mockImplementation((table: string) => {
      if (table === "bike_inventory") return inventoryUpdateChain;
      if (table === "bike_rentals") {
        return {
          select: rentalLookupChain.select,
          update: rentalUpdateChain.update,
        };
      }
      throw new Error(`Unexpected table: ${table}`);
    });

    const result = await returnBike("rental-1", "refunded", "Scratched bell");

    expect(result.success).toBe(true);
    expect(inventoryUpdateChain.update).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "available",
        current_renter_id: null,
        notes: "Scratched bell",
      }),
    );
    expect(rentalUpdateChain.update).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "returned",
        returned_to: "admin-1",
        deposit_status: "refunded",
        damage_notes: "Scratched bell",
      }),
    );
    expect(invalidate.adminBikes).toHaveBeenCalled();
    expect(track).toHaveBeenCalledWith("admin-1", "Bike Returned", {
      rentalId: "rental-1",
      depositStatus: "refunded",
    });
  });

  it("returns not found when the rental has no assigned bike", async () => {
    const rentalLookupChain = makeSingleSelectChain({
      data: { bike_id: null, status: "checked_out" },
      error: null,
    });
    mockFrom.mockReturnValue(rentalLookupChain);

    const result = await returnBike("rental-1", "forfeited");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("NOT_FOUND");
    expect(invalidate.adminBikes).not.toHaveBeenCalled();
  });

  it("returns validation when the rental is not checked out", async () => {
    const rentalLookupChain = makeSingleSelectChain({
      data: { bike_id: "bike-1", status: "reserved" },
      error: null,
    });
    mockFrom.mockReturnValue(rentalLookupChain);

    const result = await returnBike("rental-1", "forfeited");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("VALIDATION");
    expect(invalidate.adminBikes).not.toHaveBeenCalled();
  });

  it("returns a database error when the inventory update fails", async () => {
    const rentalLookupChain = makeSingleSelectChain({
      data: { bike_id: "bike-1", status: "checked_out" },
      error: null,
    });
    const inventoryUpdateChain = makeUpdateSelectSingleChain({
      data: null,
      error: { code: "42501", message: "permission denied" },
    });

    mockFrom.mockImplementation((table: string) => {
      if (table === "bike_inventory") return inventoryUpdateChain;
      if (table === "bike_rentals") return rentalLookupChain;
      throw new Error(`Unexpected table: ${table}`);
    });

    const result = await returnBike("rental-1", "forfeited");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("DATABASE");
    expect(invalidate.adminBikes).not.toHaveBeenCalled();
    expect(track).not.toHaveBeenCalled();
  });

  it("returns a database error when the rental update fails", async () => {
    const rentalLookupChain = makeSingleSelectChain({
      data: { bike_id: "bike-1", status: "checked_out" },
      error: null,
    });
    const inventoryUpdateChain = makeUpdateSelectSingleChain({ data: { status: "available" }, error: null });
    const rentalUpdateChain = makeUpdateSelectSingleChain({
      data: null,
      error: { code: "42501", message: "permission denied" },
    });

    mockFrom.mockImplementation((table: string) => {
      if (table === "bike_inventory") return inventoryUpdateChain;
      if (table === "bike_rentals") {
        return {
          select: rentalLookupChain.select,
          update: rentalUpdateChain.update,
        };
      }
      throw new Error(`Unexpected table: ${table}`);
    });

    const result = await returnBike("rental-1", "forfeited");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("DATABASE");
    expect(invalidate.adminBikes).not.toHaveBeenCalled();
    expect(track).not.toHaveBeenCalled();
  });
});

describe("addBikeToInventory", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminProfile.mockResolvedValue(ADMIN_PROFILE);
  });

  it("adds a camp-owned bike with normalized input", async () => {
    mockFrom.mockReturnValue({ insert: mockInsert });
    mockInsert.mockResolvedValue({ error: null });

    const formData = new FormData();
    formData.set("bike_id", "  B-104 ");
    formData.set("type_id", "  cruiser ");
    formData.set("notes", "  Front basket ");

    const result = await addBikeToInventory(formData);

    expect(result.success).toBe(true);
    expect(mockRequireAdminProfile).toHaveBeenCalledWith(expect.anything(), "admin-1");
    expect(mockFrom).toHaveBeenCalledWith("bike_inventory");
    expect(mockInsert).toHaveBeenCalledWith({
      bike_id: "B-104",
      type_id: "cruiser",
      ownership_type: "camp_owned",
      notes: "Front basket",
    });
    expect(invalidate.adminBikes).toHaveBeenCalled();
    expect(track).toHaveBeenCalledWith("admin-1", "Bike Added to Inventory", { bikeId: "B-104", typeId: "cruiser" });
  });

  it("rejects add-bike requests with missing bike id", async () => {
    const formData = new FormData();
    formData.set("bike_id", " ");
    formData.set("type_id", "cruiser");

    const result = await addBikeToInventory(formData);

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("VALIDATION");
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it("rejects add-bike requests with missing type id", async () => {
    const formData = new FormData();
    formData.set("bike_id", "B-104");
    formData.set("type_id", " ");

    const result = await addBikeToInventory(formData);

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("VALIDATION");
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it("returns a database error when the inventory insert fails", async () => {
    mockFrom.mockReturnValue({ insert: mockInsert });
    mockInsert.mockResolvedValue({ error: { code: "23505", message: "duplicate bike id" } });

    const formData = new FormData();
    formData.set("bike_id", "B-104");
    formData.set("type_id", "cruiser");

    const result = await addBikeToInventory(formData);

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("DATABASE");
    expect(invalidate.adminBikes).not.toHaveBeenCalled();
    expect(track).not.toHaveBeenCalled();
  });
});

describe("updateBikeStatus", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("updates a bike through a valid status transition", async () => {
    const fetchChain = makeSingleSelectChain({ data: { status: "maintenance" }, error: null });
    const updateChain = makeSimpleUpdateChain({ error: null });
    mockFrom.mockReturnValue({
      select: fetchChain.select,
      update: updateChain.update,
    });

    const result = await updateBikeStatus("bike-1", "available", "Fixed tire");

    expect(result.success).toBe(true);
    expect(updateChain.update).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "available",
        notes: "Fixed tire",
      }),
    );
    expect(invalidate.adminBikes).toHaveBeenCalled();
  });

  it("returns validation for an invalid bike status transition", async () => {
    const fetchChain = makeSingleSelectChain({ data: { status: "retired" }, error: null });
    const updateChain = makeSimpleUpdateChain({ error: null });
    mockFrom.mockReturnValue({
      select: fetchChain.select,
      update: updateChain.update,
    });

    const result = await updateBikeStatus("bike-1", "available");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("VALIDATION");
    expect(updateChain.update).not.toHaveBeenCalled();
    expect(invalidate.adminBikes).not.toHaveBeenCalled();
  });

  it("returns a database error when the bike status fetch fails", async () => {
    const fetchChain = makeSingleSelectChain({
      data: null,
      error: { code: "42501", message: "permission denied" },
    });
    mockFrom.mockReturnValue(fetchChain);

    const result = await updateBikeStatus("bike-1", "maintenance");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("DATABASE");
    expect(invalidate.adminBikes).not.toHaveBeenCalled();
  });

  it("returns a database error when the bike status update fails", async () => {
    const fetchChain = makeSingleSelectChain({ data: { status: "maintenance" }, error: null });
    const updateChain = makeSimpleUpdateChain({ error: { code: "23505", message: "constraint violation" } });
    mockFrom.mockReturnValue({
      select: fetchChain.select,
      update: updateChain.update,
    });

    const result = await updateBikeStatus("bike-1", "available");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("DATABASE");
    expect(invalidate.adminBikes).not.toHaveBeenCalled();
  });
});

describe("updateRentalStatus", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("updates a rental through a valid status transition", async () => {
    const fetchChain = makeSingleSelectChain({ data: { status: "reserved" }, error: null });
    const updateChain = makeSimpleUpdateChain({ error: null });
    mockFrom.mockReturnValue({
      select: fetchChain.select,
      update: updateChain.update,
    });

    const result = await updateRentalStatus("rental-1", "checked_out");

    expect(result.success).toBe(true);
    expect(updateChain.update).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "checked_out",
      }),
    );
    expect(invalidate.adminBikes).toHaveBeenCalled();
  });

  it("returns validation for an invalid rental status transition", async () => {
    const fetchChain = makeSingleSelectChain({ data: { status: "returned" }, error: null });
    const updateChain = makeSimpleUpdateChain({ error: null });
    mockFrom.mockReturnValue({
      select: fetchChain.select,
      update: updateChain.update,
    });

    const result = await updateRentalStatus("rental-1", "reserved");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("VALIDATION");
    expect(updateChain.update).not.toHaveBeenCalled();
    expect(invalidate.adminBikes).not.toHaveBeenCalled();
  });

  it("returns a database error when the rental status fetch fails", async () => {
    const fetchChain = makeSingleSelectChain({
      data: null,
      error: { code: "42501", message: "permission denied" },
    });
    mockFrom.mockReturnValue(fetchChain);

    const result = await updateRentalStatus("rental-1", "checked_out");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("DATABASE");
    expect(invalidate.adminBikes).not.toHaveBeenCalled();
  });

  it("returns a database error when the rental status update fails", async () => {
    const fetchChain = makeSingleSelectChain({ data: { status: "reserved" }, error: null });
    const updateChain = makeSimpleUpdateChain({ error: { code: "23505", message: "constraint violation" } });
    mockFrom.mockReturnValue({
      select: fetchChain.select,
      update: updateChain.update,
    });

    const result = await updateRentalStatus("rental-1", "checked_out");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("DATABASE");
    expect(invalidate.adminBikes).not.toHaveBeenCalled();
  });
});

interface NudgeListChain {
  select: Mock<() => NudgeListChain>;
  eq: Mock<() => NudgeListChain>;
  is: Mock<() => NudgeListChain>;
  not: Mock<(column: string) => NudgeListChain | Promise<{ data: unknown; error: unknown }>>;
  neq: Mock<() => NudgeListChain>;
}

function makeNudgeListChain(result: { data: unknown; error: unknown }) {
  const chain: NudgeListChain = {
    select: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    is: vi.fn(() => chain),
    not: vi.fn(() => chain),
    neq: vi.fn(() => chain),
  };
  chain.not.mockImplementation((column: string) =>
    column === "profiles.tshirt_size" ? Promise.resolve(result) : chain,
  );
  return chain;
}

/** Mock chain for the shelter_assignments confirm-lookup. Returns no confirmed assignments by default. */
function makeShelterAssignmentsChain(userIds: string[] = []) {
  const data = userIds.map((user_id) => ({ user_id }));
  // The shared `loadConfirmedShelterUserIds` ends in `.returns<...>()`, which
  // in supabase-js returns `this`. Expose `.returns` on the awaited builder
  // so the chain resolves to `{ data, error }` whether or not the production
  // code invokes `.returns()`.
  const awaitable = Object.assign(Promise.resolve({ data, error: null }), {
    returns: () => awaitable,
  });
  const eqYear = vi.fn(() => awaitable);
  const eqStatus = vi.fn(() => ({ eq: eqYear }));
  return { select: vi.fn(() => ({ eq: eqStatus })) };
}

/**
 * Mock chain for `documents` lookup inside `loadFullySignedUserIds`. Returns no
 * active required docs by default — `hasRequiredDocs=false` means the nudge
 * action treats every user as docs-ok, matching pre-Fix-3 behavior.
 */
function makeDocumentsChain(docIds: string[] = []) {
  const data = docIds.map((id) => ({ id }));
  const awaitable = Object.assign(Promise.resolve({ data, error: null }), {
    returns: () => awaitable,
  });
  const eqType = vi.fn(() => awaitable);
  const eqActive = vi.fn(() => ({ eq: eqType }));
  const eqYear = vi.fn(() => ({ eq: eqActive }));
  return { select: vi.fn(() => ({ eq: eqYear })) };
}

/** Mock chain for `document_signatures` lookup. Returns supplied signatures or empty. */
function makeDocumentSignaturesChain(signatures: { user_id: string; document_id: string }[] = []) {
  const awaitable = Object.assign(Promise.resolve({ data: signatures, error: null }), {
    returns: () => awaitable,
  });
  const inFn = vi.fn(() => awaitable);
  return { select: vi.fn(() => ({ in: inFn })) };
}

/** Adds shelter_wizard_done=true to nudge fixture rows so they survive the in-code filter. */
function withShelterWizardDone<T extends object>(rows: T[]): (T & { shelter_wizard_done: true })[] {
  return rows.map((r) => ({ ...r, shelter_wizard_done: true as const }));
}

describe("nudgeUnansweredBikeInterest", () => {
  const mockSendEmail = vi.mocked(sendEmail);

  beforeEach(() => {
    vi.clearAllMocks();
    mockSendEmail.mockResolvedValue({ success: true });
  });

  it("requires admin role", async () => {
    mockRequireAdminProfile.mockRejectedValueOnce(new ForbiddenError("Admin access required"));

    const result = await nudgeUnansweredBikeInterest();

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("FORBIDDEN");
    expect(mockSendEmail).not.toHaveBeenCalled();
    expect(invalidate.bikeInterest).not.toHaveBeenCalled();
  });

  it("sends an email per unanswered member and returns counts", async () => {
    mockRequireAdminProfile.mockResolvedValueOnce(ADMIN_PROFILE);
    const listChain = makeNudgeListChain({
      data: withShelterWizardDone([
        { user_id: "u1", profiles: { name: "A Person", email: "a@example.com", first_name: "A" } },
        { user_id: "u2", profiles: { name: "B Person", email: "b@example.com", first_name: "B" } },
      ]),
      error: null,
    });
    const shelterChain = makeShelterAssignmentsChain();
    const documentsChain = makeDocumentsChain();
    const signaturesChain = makeDocumentSignaturesChain();
    mockFrom.mockImplementation((table: string) => {
      if (table === "member_camp_years") return listChain;
      if (table === "shelter_assignments") return shelterChain;
      if (table === "documents") return documentsChain;
      if (table === "document_signatures") return signaturesChain;
      throw new Error(`Unexpected table: ${table}`);
    });

    const result = await nudgeUnansweredBikeInterest();

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.sent).toBe(2);
      expect(result.data.failed).toBe(0);
    }
    expect(mockSendEmail).toHaveBeenCalledTimes(2);
    expect(mockSendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "a@example.com",
        subject: "Will you want a camp bike?",
        emailType: "member_logistics_notification",
        memberId: "u1",
      }),
    );
    // Filter must require an answered attendance_response so the email
    // recipient can actually reach the bike-interest survey without being
    // blocked by the attendance gate.
    expect(listChain.not).toHaveBeenCalledWith("attendance_response", "is", null);
    expect(listChain.neq).toHaveBeenCalledWith("attendance_response", "not_attending");
    expect(invalidate.bikeInterest).toHaveBeenCalled();
  });

  it("counts failed sends without throwing", async () => {
    mockRequireAdminProfile.mockResolvedValueOnce(ADMIN_PROFILE);
    const listChain = makeNudgeListChain({
      data: withShelterWizardDone([
        { user_id: "u1", profiles: { name: "A Person", email: "a@example.com", first_name: "A" } },
        { user_id: "u2", profiles: { name: "B Person", email: "b@example.com", first_name: "B" } },
      ]),
      error: null,
    });
    const shelterChain = makeShelterAssignmentsChain();
    const documentsChain = makeDocumentsChain();
    const signaturesChain = makeDocumentSignaturesChain();
    mockFrom.mockImplementation((table: string) => {
      if (table === "member_camp_years") return listChain;
      if (table === "shelter_assignments") return shelterChain;
      if (table === "documents") return documentsChain;
      if (table === "document_signatures") return signaturesChain;
      throw new Error(`Unexpected table: ${table}`);
    });
    mockSendEmail
      .mockResolvedValueOnce({ success: true })
      .mockResolvedValueOnce({ success: false, error: "rate limited" });

    const result = await nudgeUnansweredBikeInterest();

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.sent).toBe(1);
      expect(result.data.failed).toBe(1);
    }
    expect(mockSendEmail).toHaveBeenCalledTimes(2);
    expect(invalidate.bikeInterest).toHaveBeenCalled();
  });

  it("counts rows with missing email as failed without calling sendEmail", async () => {
    mockRequireAdminProfile.mockResolvedValueOnce(ADMIN_PROFILE);
    const listChain = makeNudgeListChain({
      data: withShelterWizardDone([
        { user_id: "u1", profiles: { name: "A Person", email: null, first_name: "A" } },
        { user_id: "u2", profiles: { name: "B Person", email: null, first_name: "B" } },
      ]),
      error: null,
    });
    const shelterChain = makeShelterAssignmentsChain();
    const documentsChain = makeDocumentsChain();
    const signaturesChain = makeDocumentSignaturesChain();
    mockFrom.mockImplementation((table: string) => {
      if (table === "member_camp_years") return listChain;
      if (table === "shelter_assignments") return shelterChain;
      if (table === "documents") return documentsChain;
      if (table === "document_signatures") return signaturesChain;
      throw new Error(`Unexpected table: ${table}`);
    });

    const result = await nudgeUnansweredBikeInterest();

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.sent).toBe(0);
      expect(result.data.failed).toBe(2);
    }
    expect(mockSendEmail).not.toHaveBeenCalled();
    expect(invalidate.bikeInterest).toHaveBeenCalled();
  });

  it("contains sendEmail throws (rejection) without crashing the batch", async () => {
    mockRequireAdminProfile.mockResolvedValueOnce(ADMIN_PROFILE);
    const listChain = makeNudgeListChain({
      data: withShelterWizardDone([
        { user_id: "u1", profiles: { name: "A Person", email: "a@example.com", first_name: "A" } },
        { user_id: "u2", profiles: { name: "B Person", email: "b@example.com", first_name: "B" } },
      ]),
      error: null,
    });
    const shelterChain = makeShelterAssignmentsChain();
    const documentsChain = makeDocumentsChain();
    const signaturesChain = makeDocumentSignaturesChain();
    mockFrom.mockImplementation((table: string) => {
      if (table === "member_camp_years") return listChain;
      if (table === "shelter_assignments") return shelterChain;
      if (table === "documents") return documentsChain;
      if (table === "document_signatures") return signaturesChain;
      throw new Error(`Unexpected table: ${table}`);
    });
    mockSendEmail.mockRejectedValueOnce(new Error("smtp down")).mockResolvedValueOnce({ success: true });

    const result = await nudgeUnansweredBikeInterest();

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.sent).toBe(1);
      expect(result.data.failed).toBe(1);
    }
    expect(mockSendEmail).toHaveBeenCalledTimes(2);
  });

  it("returns DATABASE when the list query errors and never sends mail", async () => {
    mockRequireAdminProfile.mockResolvedValueOnce(ADMIN_PROFILE);
    const listChain = makeNudgeListChain({
      data: null,
      error: { code: "42501", message: "permission denied" },
    });
    mockFrom.mockImplementation((table: string) => {
      if (table === "member_camp_years") return listChain;
      throw new Error(`Unexpected table: ${table}`);
    });

    const result = await nudgeUnansweredBikeInterest();

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("DATABASE");
    expect(mockSendEmail).not.toHaveBeenCalled();
    expect(invalidate.bikeInterest).not.toHaveBeenCalled();
  });
});
