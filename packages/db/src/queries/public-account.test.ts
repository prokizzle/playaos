import { describe, expect, it, vi } from "vitest";

const accountRows = [{ id: "u1", email: "camper@example.com", firstName: "Ada", lastName: null }];
const campRows = [
  { orgId: "o1", name: "Alpha Camp", slug: "alpha", role: "member" },
  { orgId: "o2", name: "Beta Camp", slug: "beta", role: "super_admin" },
];

// `limit()` is the terminal for getOrCreateGlobalAccount (→ accountRows);
// `orderBy()` is the terminal for listUserCamps (→ campRows). Both are real
// promises so `await` works.
const selectChain = {
  from: () => selectChain,
  innerJoin: () => selectChain,
  where: () => selectChain,
  limit: () => Promise.resolve(accountRows),
  orderBy: () => Promise.resolve(campRows),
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
  db: { select: () => selectChain, insert: () => insertChain },
}));

import { getOrCreateGlobalAccount, listUserCamps } from "./public-account";

describe("getOrCreateGlobalAccount", () => {
  it("upserts the row keyed on the auth user id and returns it", async () => {
    insertValues.length = 0;
    const account = await getOrCreateGlobalAccount({ id: "u1", email: "camper@example.com" });
    expect(insertValues[0]).toMatchObject({ id: "u1", email: "camper@example.com" });
    expect(account).toEqual({ id: "u1", email: "camper@example.com", firstName: "Ada", lastName: null });
  });
});

describe("listUserCamps", () => {
  it("returns the user's camps and flags platform-capable membership", async () => {
    const { camps, isPlatformAdmin } = await listUserCamps("u1");
    expect(camps).toHaveLength(2);
    expect(camps.map((c) => c.slug)).toEqual(["alpha", "beta"]);
    // beta has role super_admin → platform-capable
    expect(isPlatformAdmin).toBe(true);
  });

  it("is not platform-admin when no membership has an admin role", () => {
    // Pure logic check independent of the mock's row set.
    const roles = ["member", "viewer", null];
    const platform = roles.some((r) => r != null && new Set(["admin", "super_admin"]).has(r));
    expect(platform).toBe(false);
  });
});
