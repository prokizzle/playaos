import { describe, expect, it, vi } from "vitest";

// `limit()` is the terminal for verifyPublicApiKey's lookup; update().set().where()
// is the best-effort last-used bump, which must settle before verification returns.
const selectRows: Array<{
  id: string;
  supabaseUserId: string;
  email: string | null;
  accountStatus: string;
}> = [];
let limitRejectCount = 0;
function poolCheckoutTimeout(): Error {
  return Object.assign(new Error("(ECHECKOUTTIMEOUT) unable to check out connection from the pool"), {
    code: "ECHECKOUTTIMEOUT",
  });
}
const selectChain = {
  from: () => selectChain,
  innerJoin: () => selectChain,
  where: () => selectChain,
  limit: () => {
    if (limitRejectCount > 0) {
      limitRejectCount--;
      return Promise.reject(poolCheckoutTimeout());
    }
    return Promise.resolve(selectRows);
  },
};
let updateRejects = false;
let pendingUpdate: Promise<void> | undefined;
let updateStarted = false;
const updateChain = {
  set: () => ({
    where: () => {
      updateStarted = true;
      return (
        pendingUpdate ?? (updateRejects ? Promise.reject(new Error("last_used_at write failed")) : Promise.resolve())
      );
    },
  }),
};

vi.mock("../client", () => ({
  dbAdmin: { select: () => selectChain, update: () => updateChain },
}));

import { verifyPublicApiKey } from "./public-api-keys";

describe("verifyPublicApiKey", () => {
  it("finishes the timestamp write before returning so a serverless response cannot freeze an open transaction", async () => {
    selectRows.length = 0;
    selectRows.push({
      id: "key-pending",
      supabaseUserId: "11111111-1111-4111-8111-111111111111",
      email: "owner@example.com",
      accountStatus: "active",
    });
    updateRejects = false;
    updateStarted = false;
    let releaseUpdate: (() => void) | undefined;
    pendingUpdate = new Promise<void>((resolve) => {
      releaseUpdate = resolve;
    });
    let verificationReturned = false;
    const verification = verifyPublicApiKey("pk_user_valid").then((result) => {
      verificationReturned = true;
      return result;
    });
    try {
      await vi.waitFor(() => expect(updateStarted).toBe(true));
      expect(verificationReturned).toBe(false);
      releaseUpdate?.();
      await expect(verification).resolves.toMatchObject({ keyId: "key-pending" });
    } finally {
      releaseUpdate?.();
      pendingUpdate = undefined;
    }
  });

  it("returns null (without querying) for a key missing the pk_user_ prefix", async () => {
    expect(await verifyPublicApiKey("not-a-key")).toBeNull();
  });

  it("returns null when no active key matches (unknown or revoked)", async () => {
    selectRows.length = 0;
    expect(await verifyPublicApiKey("pk_user_deadbeef")).toBeNull();
  });

  it("returns the owning account for a valid, non-revoked key", async () => {
    selectRows.length = 0;
    updateRejects = false;
    selectRows.push({
      id: "key-1",
      supabaseUserId: "11111111-1111-4111-8111-111111111111",
      email: "owner@example.com",
      accountStatus: "active",
    });
    expect(await verifyPublicApiKey("pk_user_valid")).toEqual({
      supabaseUserId: "11111111-1111-4111-8111-111111111111",
      keyId: "key-1",
      email: "owner@example.com",
    });
  });

  it("returns null when the owning global account is inactive", async () => {
    selectRows.length = 0;
    selectRows.push({
      id: "key-inactive",
      supabaseUserId: "11111111-1111-4111-8111-111111111111",
      email: "owner@example.com",
      accountStatus: "inactive",
    });
    expect(await verifyPublicApiKey("pk_user_valid")).toBeNull();
  });

  it("still resolves the account when the best-effort last_used_at write fails", async () => {
    selectRows.length = 0;
    selectRows.push({
      id: "key-2",
      supabaseUserId: "22222222-2222-4222-8222-222222222222",
      email: "owner-2@example.com",
      accountStatus: "active",
    });
    updateRejects = true;
    await expect(verifyPublicApiKey("pk_user_valid")).resolves.toEqual({
      supabaseUserId: "22222222-2222-4222-8222-222222222222",
      keyId: "key-2",
      email: "owner-2@example.com",
    });
    updateRejects = false;
  });

  it("retries a transient pool-checkout timeout and resolves the account", async () => {
    selectRows.length = 0;
    updateRejects = false;
    limitRejectCount = 1;
    selectRows.push({
      id: "key-3",
      supabaseUserId: "33333333-3333-4333-8333-333333333333",
      email: "owner-3@example.com",
      accountStatus: "active",
    });
    await expect(verifyPublicApiKey("pk_user_valid")).resolves.toEqual({
      supabaseUserId: "33333333-3333-4333-8333-333333333333",
      keyId: "key-3",
      email: "owner-3@example.com",
    });
    expect(limitRejectCount).toBe(0);
  });

  it("gives up and throws once retries are exhausted", async () => {
    selectRows.length = 0;
    limitRejectCount = 10;
    await expect(verifyPublicApiKey("pk_user_valid")).rejects.toMatchObject({ code: "ECHECKOUTTIMEOUT" });
    limitRejectCount = 0;
  });
});
