import { beforeEach, describe, expect, it } from "vitest";

import type { ToolResult } from "../tool-results";
import { __resetAccountWriteLimit, ACCOUNT_WRITE_LIMIT, withAccount, withAccountWrite } from "./account-auth";

const USER = "11111111-1111-4111-8111-111111111111";

/** A properly-authed request: account on `http.authInfo.extra` + the write scope on `http.authInfo.scopes`. */
function authed(overrides: { scopes?: string[]; supabaseUserId?: string | null; email?: string | null } = {}) {
  const extra: Record<string, unknown> = {};
  if (overrides.supabaseUserId !== null) extra.supabaseUserId = overrides.supabaseUserId ?? USER;
  if (overrides.email !== undefined && overrides.email !== null) extra.email = overrides.email;
  return { http: { authInfo: { scopes: overrides.scopes ?? ["public:write"], extra } } };
}

const ok = async (): Promise<ToolResult> => ({ content: [{ type: "text", text: "ok" }] });

describe("withAccountWrite", () => {
  beforeEach(() => __resetAccountWriteLimit());

  it("runs the handler with the resolved account when authed + scoped", async () => {
    let seen: string | undefined;
    const r = await withAccountWrite(authed({ email: "o@x.com" }), async (acc) => {
      seen = acc.supabaseUserId;
      expect(acc.email).toBe("o@x.com");
      return ok();
    });
    expect(seen).toBe(USER);
    expect(r.isError).toBeFalsy();
  });

  it("fails closed (no handler) when there is no account", async () => {
    let ran = false;
    const r = await withAccountWrite({}, async () => {
      ran = true;
      return ok();
    });
    expect(ran).toBe(false);
    expect(r.isError).toBe(true);
  });

  it("fails closed when authInfo carries no scopes", async () => {
    let ran = false;
    const r = await withAccountWrite(authed({ scopes: [] }), async () => {
      ran = true;
      return ok();
    });
    expect(ran).toBe(false);
    expect(r.isError).toBe(true);
  });

  it("rejects a read-only token (missing the write scope)", async () => {
    let ran = false;
    const r = await withAccountWrite(authed({ scopes: ["public:read"] }), async () => {
      ran = true;
      return ok();
    });
    expect(ran).toBe(false);
    expect(r.isError).toBe(true);
  });

  it("enforces a per-account write rate limit, isolated per account", async () => {
    // Burn the whole window for USER.
    for (let i = 0; i < ACCOUNT_WRITE_LIMIT; i++) {
      const r = await withAccountWrite(authed(), ok);
      expect(r.isError).toBeFalsy();
    }
    const over = await withAccountWrite(authed(), ok);
    expect(over.isError).toBe(true);

    // A different account is unaffected.
    const other = await withAccountWrite(authed({ supabaseUserId: "22222222-2222-4222-8222-222222222222" }), ok);
    expect(other.isError).toBeFalsy();
  });

  it("does not count rejected (unauthorized) calls against the account limit", async () => {
    // A scope-rejected call never reaches overWriteLimit (the bucket is only incremented
    // after the scope check passes), so it consumes no rate-limit budget.
    for (let i = 0; i < ACCOUNT_WRITE_LIMIT + 5; i++) {
      await withAccountWrite(authed({ scopes: ["public:read"] }), ok);
    }
    const good = await withAccountWrite(authed(), ok);
    expect(good.isError).toBeFalsy();
  });
});

describe("withAccount", () => {
  it("runs the handler with the resolved account when an account is present", async () => {
    let seen: string | undefined;
    const r = await withAccount(authed({ email: "o@x.com" }), async (acc) => {
      seen = acc.supabaseUserId;
      expect(acc.email).toBe("o@x.com");
      return ok();
    });
    expect(seen).toBe(USER);
    expect(r.isError).toBeFalsy();
  });

  it("does not require a write scope (reads are allowed on a read-only token)", async () => {
    let ran = false;
    const r = await withAccount(authed({ scopes: ["public:read"] }), async () => {
      ran = true;
      return ok();
    });
    expect(ran).toBe(true);
    expect(r.isError).toBeFalsy();
  });

  it("fails closed (no handler) when there is no account", async () => {
    let ran = false;
    const r = await withAccount({}, async () => {
      ran = true;
      return ok();
    });
    expect(ran).toBe(false);
    expect(r.isError).toBe(true);
  });
});
