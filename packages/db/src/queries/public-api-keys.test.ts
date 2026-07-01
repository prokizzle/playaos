import { describe, expect, it, vi } from "vitest";

// `limit()` is the terminal for verifyPublicApiKey's lookup; update().set().where()
// is the best-effort last-used bump (awaited → void).
const selectRows: Array<{ id: string; supabaseUserId: string }> = [];
const selectChain = {
  from: () => selectChain,
  where: () => selectChain,
  limit: () => Promise.resolve(selectRows),
};
let updateRejects = false;
const updateChain = {
  set: () => ({
    where: () => (updateRejects ? Promise.reject(new Error("last_used_at write failed")) : Promise.resolve(undefined)),
  }),
};

vi.mock("../client", () => ({
  db: { select: () => selectChain, update: () => updateChain },
}));

import { verifyPublicApiKey } from "./public-api-keys";

describe("verifyPublicApiKey", () => {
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
    selectRows.push({ id: "key-1", supabaseUserId: "11111111-1111-4111-8111-111111111111" });
    expect(await verifyPublicApiKey("pk_user_valid")).toEqual({
      supabaseUserId: "11111111-1111-4111-8111-111111111111",
      keyId: "key-1",
    });
  });

  it("still resolves the account when the best-effort last_used_at write fails", async () => {
    selectRows.length = 0;
    selectRows.push({ id: "key-2", supabaseUserId: "22222222-2222-4222-8222-222222222222" });
    updateRejects = true;
    await expect(verifyPublicApiKey("pk_user_valid")).resolves.toEqual({
      supabaseUserId: "22222222-2222-4222-8222-222222222222",
      keyId: "key-2",
    });
    updateRejects = false;
  });
});
