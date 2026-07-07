import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockSelectQueue, mockInsert } = vi.hoisted(() => {
  const mockSelectQueue: unknown[][] = [];
  const mockInsert = vi.fn(() => ({
    values: vi.fn(() => ({ onConflictDoNothing: vi.fn().mockResolvedValue([]) })),
  }));
  return { mockSelectQueue, mockInsert };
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
    insert: mockInsert,
  },
}));

import { dbAdmin } from "@playa-os/db/client";
import { NotFoundError } from "@playa-os/portal-infra/errors";

import { dismissDuplicate } from "./dismiss-duplicate";

const PROFILE_A = "aaaaaaaa-0000-4000-8000-000000000001";
const PROFILE_B = "bbbbbbbb-0000-4000-8000-000000000002";

function resetMocks() {
  mockSelectQueue.length = 0;
  mockInsert.mockClear();
  vi.mocked(dbAdmin.select).mockClear();
}

describe("dismissDuplicate", () => {
  beforeEach(resetMocks);

  it("throws when dismissing a profile as a duplicate of itself", async () => {
    await expect(dismissDuplicate(PROFILE_A, PROFILE_A)).rejects.toThrow(
      "Cannot dismiss a profile as a duplicate of itself",
    );
  });

  it("throws NotFoundError when fewer than two profiles are found in the org", async () => {
    mockSelectQueue.push([{ id: PROFILE_A }]); // only one found
    await expect(dismissDuplicate(PROFILE_A, PROFILE_B)).rejects.toThrow(NotFoundError);
  });

  it("throws NotFoundError when neither profile belongs to the org", async () => {
    mockSelectQueue.push([]); // none found
    await expect(dismissDuplicate(PROFILE_A, PROFILE_B)).rejects.toThrow(NotFoundError);
  });

  it("inserts the dismissed pair when both profiles are found", async () => {
    mockSelectQueue.push([{ id: PROFILE_A }, { id: PROFILE_B }]);
    await expect(dismissDuplicate(PROFILE_A, PROFILE_B)).resolves.toBeUndefined();
    expect(mockInsert).toHaveBeenCalledOnce();
  });

  it("stores the pair in canonical (sorted) order regardless of argument order", async () => {
    // PROFILE_B lexicographically < PROFILE_A? Let's check the sort
    const [canonA, canonB] = [PROFILE_A, PROFILE_B].sort((a, b) => a.localeCompare(b));

    mockSelectQueue.push([{ id: PROFILE_A }, { id: PROFILE_B }]);
    await dismissDuplicate(PROFILE_A, PROFILE_B);

    const insertedValues = mockInsert.mock.results[0].value.values.mock.calls[0][0];
    expect(insertedValues.profileIdA).toBe(canonA);
    expect(insertedValues.profileIdB).toBe(canonB);
  });

  it("produces the same canonical key regardless of argument order", async () => {
    const [canonA, canonB] = [PROFILE_A, PROFILE_B].sort((a, b) => a.localeCompare(b));

    // Forward order
    mockSelectQueue.push([{ id: PROFILE_A }, { id: PROFILE_B }]);
    await dismissDuplicate(PROFILE_A, PROFILE_B);
    const fwdValues = mockInsert.mock.results[0].value.values.mock.calls[0][0];

    mockInsert.mockClear();

    // Reverse order
    mockSelectQueue.push([{ id: PROFILE_A }, { id: PROFILE_B }]);
    await dismissDuplicate(PROFILE_B, PROFILE_A);
    const revValues = mockInsert.mock.results[0].value.values.mock.calls[0][0];

    expect(fwdValues.profileIdA).toBe(canonA);
    expect(fwdValues.profileIdB).toBe(canonB);
    expect(revValues.profileIdA).toBe(canonA);
    expect(revValues.profileIdB).toBe(canonB);
  });

  it("stores the calling admin's profileId as dismissedBy", async () => {
    mockSelectQueue.push([{ id: PROFILE_A }, { id: PROFILE_B }]);
    await dismissDuplicate(PROFILE_A, PROFILE_B);

    const insertedValues = mockInsert.mock.results[0].value.values.mock.calls[0][0];
    expect(insertedValues.dismissedBy).toBe("admin-1");
    expect(insertedValues.orgId).toBe("org-1");
  });

  it("uses onConflictDoNothing for idempotency (duplicate dismiss does not throw)", async () => {
    mockSelectQueue.push([{ id: PROFILE_A }, { id: PROFILE_B }]);
    await expect(dismissDuplicate(PROFILE_A, PROFILE_B)).resolves.toBeUndefined();

    const chain = mockInsert.mock.results[0].value;
    expect(chain.values.mock.results[0].value.onConflictDoNothing).toHaveBeenCalledOnce();
  });
});
