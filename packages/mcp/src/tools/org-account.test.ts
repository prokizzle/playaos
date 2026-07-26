import { beforeEach, describe, expect, it, vi } from "vitest";

const mockListUserCamps = vi.fn();
const mockAbilityFindMany = vi.fn();
vi.mock("@playa-os/db", () => ({
  listUserCamps: (...a: unknown[]) => mockListUserCamps(...a),
  dbAdmin: { query: { orgAbilities: { findMany: (...a: unknown[]) => mockAbilityFindMany(...a) } } },
  orgAbilities: { orgId: "org_id", role: "role" },
}));

import type { ToolResult } from "../tool-results";
import { type OrgAccount, withOrgAccount } from "./org-account";

const USER = "11111111-1111-4111-8111-111111111111";
const authed = { authInfo: { scopes: ["public:write"], extra: { supabaseUserId: USER } } };
const ok = async (): Promise<ToolResult> => ({ content: [{ type: "text", text: "ok" }] });

describe("withOrgAccount", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListUserCamps.mockResolvedValue({
      camps: [{ orgId: "org-1", name: "Waffles", slug: "waffles", role: "admin" }],
      isPlatformAdmin: false,
    });
    // Admin's seeded CASL rows: `manage` covers every action on Member.
    mockAbilityFindMany.mockResolvedValue([{ action: "manage", subject: "Member", conditions: null, inverted: false }]);
  });

  it("fails closed (no handler) when there is no account", async () => {
    let ran = false;
    const r = await withOrgAccount({}, "waffles", async () => {
      ran = true;
      return ok();
    });
    expect(ran).toBe(false);
    expect(r.isError).toBe(true);
    expect(mockListUserCamps).not.toHaveBeenCalled();
    expect(mockAbilityFindMany).not.toHaveBeenCalled();
  });

  it("fails closed on a blank orgSlug", async () => {
    let ran = false;
    const r = await withOrgAccount(authed, "  ", async () => {
      ran = true;
      return ok();
    });
    expect(ran).toBe(false);
    expect(r.isError).toBe(true);
  });

  it("rejects a camp the caller has no profile in (never builds an ability)", async () => {
    let ran = false;
    const r = await withOrgAccount(authed, "other-camp", async () => {
      ran = true;
      return ok();
    });
    expect(ran).toBe(false);
    expect(r.isError).toBe(true);
    expect(mockListUserCamps).toHaveBeenCalledWith(USER);
    expect(mockAbilityFindMany).not.toHaveBeenCalled();
  });

  it("returns a sanitized tool error (not a throw) when the camps lookup fails", async () => {
    mockListUserCamps.mockRejectedValueOnce(new Error("db exploded: secret connstring"));
    let ran = false;
    const r = await withOrgAccount(authed, "waffles", async () => {
      ran = true;
      return ok();
    });
    expect(ran).toBe(false);
    expect(r.isError).toBe(true);
    expect(r.content[0].text).not.toContain("secret connstring");
  });

  it("returns a sanitized tool error (not a throw) when the ability lookup fails", async () => {
    mockAbilityFindMany.mockRejectedValueOnce(new Error("db exploded: secret connstring"));
    let ran = false;
    const r = await withOrgAccount(authed, "waffles", async () => {
      ran = true;
      return ok();
    });
    expect(ran).toBe(false);
    expect(r.isError).toBe(true);
    expect(r.content[0].text).not.toContain("secret connstring");
  });

  it("runs the handler with the resolved org account + a CASL ability when the caller is a member", async () => {
    let seen: OrgAccount | undefined;
    const r = await withOrgAccount(authed, "waffles", async (acc) => {
      seen = acc;
      return ok();
    });
    expect(r.isError).toBeFalsy();
    expect(seen?.supabaseUserId).toBe(USER);
    expect(seen?.orgId).toBe("org-1");
    expect(seen?.orgSlug).toBe("waffles");
    expect(seen?.role).toBe("admin");
    // The ability is built from the camp's org-abilities rows for the caller's role.
    expect(seen?.ability.can("read", "Member")).toBe(true);
    expect(mockAbilityFindMany).toHaveBeenCalled();
  });

  it("builds the ability for `member` when the caller's role is null", async () => {
    mockListUserCamps.mockResolvedValue({
      camps: [{ orgId: "org-1", name: "Waffles", slug: "waffles", role: null }],
      isPlatformAdmin: false,
    });
    mockAbilityFindMany.mockResolvedValue([{ action: "read", subject: "Shift", conditions: null, inverted: false }]);
    let seen: OrgAccount | undefined;
    await withOrgAccount(authed, "waffles", async (acc) => {
      seen = acc;
      return ok();
    });
    expect(seen?.role).toBeNull();
    expect(seen?.ability.can("read", "Shift")).toBe(true);
    expect(seen?.ability.can("read", "Member")).toBe(false);
  });
});
