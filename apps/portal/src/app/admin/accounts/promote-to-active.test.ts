import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockSelectQueue, mockUpdate, mockUpdateReturning, mockInsert, mockTransaction } = vi.hoisted(() => {
  const mockSelectQueue: unknown[] = [];

  // mockUpdateReturning is the terminal mock for the profiles UPDATE chain.
  // By default it resolves to one updated row; tests that need a different count can override it.
  const mockUpdateReturning = vi.fn().mockResolvedValue([{ id: "profile-id-1" }]);
  const mockUpdate = vi.fn(() => ({
    set: vi.fn(() => ({
      where: vi.fn(() => ({
        returning: mockUpdateReturning,
      })),
    })),
  }));
  const mockInsert = vi.fn(() => ({
    values: vi.fn(() => ({ onConflictDoNothing: vi.fn().mockResolvedValue([]) })),
  }));

  interface MockTx {
    update: typeof mockUpdate;
    insert: typeof mockInsert;
  }
  const mockTx: MockTx = { update: mockUpdate, insert: mockInsert };
  const mockTransaction = vi.fn(async (fn: (tx: MockTx) => Promise<unknown>) => fn(mockTx));

  return { mockSelectQueue, mockUpdate, mockUpdateReturning, mockInsert, mockTransaction };
});

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: vi.fn().mockResolvedValue({
    orgId: "org-1",
    profileId: "admin-1",
    userId: "admin-1",
    clerkUserId: "clerk-admin-1",
    role: "admin",
    email: "admin@example.com",
  }),
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(async () => mockSelectQueue.shift() ?? []),
      })),
    })),
    transaction: mockTransaction,
  },
}));

vi.mock("@playa-os/portal-data/queries/active-year", () => ({
  getActiveYear: vi.fn().mockResolvedValue({ year: 2026, orgId: "org-1", status: "active" }),
}));

vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: {
    adminProfiles: vi.fn(),
    adminAccounts: vi.fn(),
  },
}));

import { dbAdmin } from "@playa-os/db/client";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ValidationError } from "@playa-os/portal-infra/errors";

import { promoteToActive } from "./promote-to-active";

const PROFILE_1 = "profile-id-1";
const PROFILE_2 = "profile-id-2";

const registeredProfile = { id: PROFILE_1, status: "registered" };
const activeProfile = { id: PROFILE_1, status: "active" };

function resetMocks() {
  mockSelectQueue.length = 0;
  mockUpdate.mockClear();
  mockUpdateReturning.mockReset();
  mockUpdateReturning.mockResolvedValue([{ id: PROFILE_1 }]);
  mockInsert.mockClear();
  mockTransaction.mockClear();
  vi.mocked(dbAdmin.select).mockClear();
  vi.mocked(invalidate.adminProfiles).mockClear();
  vi.mocked(invalidate.adminAccounts).mockClear();
  vi.mocked(getActiveYear).mockResolvedValue({ year: 2026, orgId: "org-1", status: "active" });
}

describe("promoteToActive", () => {
  beforeEach(resetMocks);

  it("returns {promoted: 0} immediately for an empty array without touching the DB", async () => {
    const result = await promoteToActive([]);
    expect(result).toEqual({ promoted: 0 });
    expect(dbAdmin.select).not.toHaveBeenCalled();
  });

  it("deduplicates profile IDs before processing", async () => {
    mockSelectQueue.push([registeredProfile]);
    const result = await promoteToActive([PROFILE_1, PROFILE_1, PROFILE_1]);
    expect(result).toEqual({ promoted: 1 });
    expect(dbAdmin.select).toHaveBeenCalledOnce(); // only one org-check query
  });

  it("throws ValidationError when a profile is not found in the org", async () => {
    mockSelectQueue.push([]); // org check returns nothing
    await expect(promoteToActive([PROFILE_1])).rejects.toThrow(ValidationError);
    await expect(promoteToActive([PROFILE_1]).catch((e) => e.message)).resolves.toMatch(/not found/i);
  });

  it("throws ValidationError when fewer profiles are found than requested", async () => {
    mockSelectQueue.push([registeredProfile]); // only one of two found
    await expect(promoteToActive([PROFILE_1, PROFILE_2])).rejects.toThrow(ValidationError);
  });

  it("throws ValidationError (eligibility guard) when a profile is already active", async () => {
    mockSelectQueue.push([activeProfile]);
    const error = await promoteToActive([PROFILE_1]).catch((e) => e);
    expect(error).toBeInstanceOf(ValidationError);
    expect(error.message).toMatch(/already active/i);
  });

  it("throws ValidationError when any profile in a batch is already active", async () => {
    mockSelectQueue.push([registeredProfile, { id: PROFILE_2, status: "active" }]);
    await expect(promoteToActive([PROFILE_1, PROFILE_2])).rejects.toThrow(ValidationError);
  });

  it("does not run a transaction when the eligibility guard rejects", async () => {
    mockSelectQueue.push([activeProfile]);
    await promoteToActive([PROFILE_1]).catch((_e) => _e);
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it("runs a DB transaction on success", async () => {
    mockSelectQueue.push([registeredProfile]);
    await promoteToActive([PROFILE_1]);
    expect(mockTransaction).toHaveBeenCalledOnce();
  });

  it("returns the count of promoted profiles", async () => {
    mockSelectQueue.push([registeredProfile, { id: PROFILE_2, status: "registered" }]);
    mockUpdateReturning.mockResolvedValue([{ id: PROFILE_1 }, { id: PROFILE_2 }]);
    const result = await promoteToActive([PROFILE_1, PROFILE_2]);
    expect(result).toEqual({ promoted: 2 });
  });

  it("updates profiles status and role inside the transaction", async () => {
    mockSelectQueue.push([registeredProfile]);
    await promoteToActive([PROFILE_1]);
    expect(mockUpdate).toHaveBeenCalled();
  });

  it("upserts memberCampYears inside the transaction when an active year exists", async () => {
    mockSelectQueue.push([registeredProfile]);
    await promoteToActive([PROFILE_1]);
    expect(mockInsert).toHaveBeenCalled();
  });

  it("skips memberCampYears upsert and application update when no active year exists", async () => {
    vi.mocked(getActiveYear).mockResolvedValue(null);
    mockSelectQueue.push([registeredProfile]);
    await promoteToActive([PROFILE_1]);
    // update is called once (profiles) but insert (memberCampYears) is skipped
    expect(mockUpdate).toHaveBeenCalledTimes(1);
    expect(mockInsert).not.toHaveBeenCalled();
  });

  it("invalidates admin caches on success", async () => {
    mockSelectQueue.push([registeredProfile]);
    await promoteToActive([PROFILE_1]);
    expect(invalidate.adminProfiles).toHaveBeenCalled();
    expect(invalidate.adminAccounts).toHaveBeenCalled();
  });

  it("does not invalidate caches when the eligibility guard throws", async () => {
    mockSelectQueue.push([activeProfile]);
    await promoteToActive([PROFILE_1]).catch((_e) => _e);
    expect(invalidate.adminProfiles).not.toHaveBeenCalled();
    expect(invalidate.adminAccounts).not.toHaveBeenCalled();
  });
});
