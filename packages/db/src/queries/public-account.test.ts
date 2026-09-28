import { beforeEach, describe, expect, it, vi } from "vitest";

const accountRows = [{ id: "u1", email: "camper@example.com", firstName: "Ada", lastName: null, status: "active" }];
// A listUserCamps test reassigns `campRows` to a member-only set; the
// listUserCamps suite resets it before each test (see beforeEach) so the tests
// stay order-independent.
const DEFAULT_CAMP_ROWS = [
  { orgId: "o1", name: "Alpha Camp", slug: "alpha", role: "member" },
  { orgId: "o2", name: "Beta Camp", slug: "beta", role: "super_admin" },
];
let campRows = [...DEFAULT_CAMP_ROWS];

// `limit()` is the terminal for getOrCreateGlobalAccount (→ accountRows);
// `orderBy()` is the terminal for listUserCamps (→ campRows). Both are real
// promises so `await` works. `mockLimit` is a spy so a test can make one
// attempt fail transiently (pooler checkout timeout, PLAYA-OS-15).
const mockLimit = vi.fn(() => Promise.resolve(accountRows));
const selectChain = {
  from: () => selectChain,
  innerJoin: () => selectChain,
  where: () => selectChain,
  limit: () => mockLimit(),
  orderBy: () => Promise.resolve([...campRows]),
};

// update().set() → { where() → deferred }
// Deferred is thenable (await resolves to void) AND has .returning() for the
// chain used by updateGlobalAccount and deactivateGlobalAccount.
let setValues: Record<string, unknown> = {};
function makeWhereResult(): Promise<void> & {
  returning: () => Promise<
    { id: string; email: string; firstName: string | null; lastName: string | null; status: string }[]
  >;
} {
  const rows = [
    {
      id: "u1",
      email: "camper@example.com",
      firstName: (setValues.firstName as string | null) ?? null,
      lastName: (setValues.lastName as string | null) ?? null,
      status: (setValues.status as string) ?? "active",
    },
  ];
  return Object.assign(Promise.resolve(undefined), {
    returning: () => Promise.resolve(rows),
  });
}

const updateChain = {
  set: (v: Record<string, unknown>) => {
    setValues = v;
    return { where: () => makeWhereResult() };
  },
};

const insertValues: unknown[] = [];
const insertChain = {
  values: (v: unknown) => {
    insertValues.push(v);
    return insertChain;
  },
  onConflictDoNothing: () => Promise.resolve(undefined),
};

vi.mock("../client", () => ({
  dbAdmin: {
    select: () => selectChain,
    insert: () => insertChain,
    update: () => updateChain,
  },
}));

import { drizzleWrappedPoolCheckoutTimeout } from "../pool-timeout.fixture";
import {
  deactivateGlobalAccount,
  getGlobalAccountById,
  getOrCreateGlobalAccount,
  getSupabaseUserIdByEmail,
  isListableCampProfileStatus,
  listUserCamps,
  updateGlobalAccount,
} from "./public-account";

describe("getSupabaseUserIdByEmail", () => {
  it("returns the auth user id for a known email", async () => {
    const id = await getSupabaseUserIdByEmail({ select: () => selectChain } as never, "camper@example.com");
    expect(id).toBe("u1");
  });

  it("returns null when multiple global_accounts rows share the email", async () => {
    const ambiguousChain = {
      from: () => ambiguousChain,
      where: () => ambiguousChain,
      limit: () => Promise.resolve([{ id: "u1" }, { id: "u2" }]),
    };
    const id = await getSupabaseUserIdByEmail({ select: () => ambiguousChain } as never, "camper@example.com");
    expect(id).toBeNull();
  });
});

describe("getOrCreateGlobalAccount", () => {
  it("upserts the row keyed on the auth user id and returns it", async () => {
    insertValues.length = 0;
    const account = await getOrCreateGlobalAccount({ id: "u1", email: "camper@example.com" });
    expect(insertValues[0]).toMatchObject({ id: "u1", email: "camper@example.com" });
    expect(account).toEqual({
      id: "u1",
      email: "camper@example.com",
      firstName: "Ada",
      lastName: null,
      status: "active",
    });
  });
});

describe("updateGlobalAccount", () => {
  it("updates name fields and returns the updated account", async () => {
    const account = await updateGlobalAccount("u1", { firstName: "Ada", lastName: "Lovelace" });
    expect(account).toEqual({
      id: "u1",
      email: "camper@example.com",
      firstName: "Ada",
      lastName: "Lovelace",
      status: "active",
    });
  });
});

describe("deactivateGlobalAccount", () => {
  it("sets status to inactive", async () => {
    const account = await deactivateGlobalAccount("u1");
    expect(account.status).toBe("inactive");
  });
});

describe("getGlobalAccountById", () => {
  it("returns the account row", async () => {
    await expect(getGlobalAccountById("u1")).resolves.toEqual(accountRows[0]);
  });

  // /mcp's OAuth auth path reads this row before every authenticated request;
  // under pooler saturation Supavisor answers ECHECKOUTTIMEOUT for a few
  // milliseconds, which used to reject the request as an auth failure
  // (PLAYA-OS-15). The retry is what makes the distinction between "auth
  // failed" and "pooler was briefly full".
  it("waits out a transient pooler checkout timeout instead of failing auth", async () => {
    mockLimit.mockClear();
    mockLimit.mockRejectedValueOnce(drizzleWrappedPoolCheckoutTimeout());

    await expect(getGlobalAccountById("u1")).resolves.toEqual(accountRows[0]);
    expect(mockLimit).toHaveBeenCalledTimes(2);
  });
});

describe("listUserCamps", () => {
  beforeEach(() => {
    campRows = [...DEFAULT_CAMP_ROWS];
  });

  it("returns the user's camps and flags platform-capable membership", async () => {
    const { camps, isPlatformAdmin } = await listUserCamps("u1");
    expect(camps).toHaveLength(2);
    expect(camps.map((c) => c.slug)).toEqual(["alpha", "beta"]);
    // beta has role super_admin → platform-capable
    expect(isPlatformAdmin).toBe(true);
  });

  it("is not platform-admin when all memberships are member-only", async () => {
    campRows = [
      { orgId: "o1", name: "Alpha Camp", slug: "alpha", role: "member" },
      { orgId: "o2", name: "Beta Camp", slug: "beta", role: "member" },
    ];
    const { camps, isPlatformAdmin } = await listUserCamps("u1");
    expect(camps).toHaveLength(2);
    expect(isPlatformAdmin).toBe(false);
  });
});

describe("isListableCampProfileStatus", () => {
  it("matches portal auth: only inactive and rejected are refused", () => {
    expect(isListableCampProfileStatus(null)).toBe(true);
    expect(isListableCampProfileStatus(undefined)).toBe(true);
    expect(isListableCampProfileStatus("active")).toBe(true);
    expect(isListableCampProfileStatus("registered")).toBe(true);
    expect(isListableCampProfileStatus("inactive")).toBe(false);
    expect(isListableCampProfileStatus("rejected")).toBe(false);
  });
});
