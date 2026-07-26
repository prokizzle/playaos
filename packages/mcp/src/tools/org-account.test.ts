import { beforeEach, describe, expect, it, vi } from "vitest";

const mockListUserCamps = vi.fn();
vi.mock("@playa-os/db", () => ({
  listUserCamps: (...a: unknown[]) => mockListUserCamps(...a),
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

  it("rejects a camp the caller has no profile in", async () => {
    let ran = false;
    const r = await withOrgAccount(authed, "other-camp", async () => {
      ran = true;
      return ok();
    });
    expect(ran).toBe(false);
    expect(r.isError).toBe(true);
    expect(mockListUserCamps).toHaveBeenCalledWith(USER);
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

  it("runs the handler with the resolved org account when the caller is a member", async () => {
    let seen: OrgAccount | undefined;
    const r = await withOrgAccount(authed, "waffles", async (acc) => {
      seen = acc;
      return ok();
    });
    expect(r.isError).toBeFalsy();
    expect(seen).toEqual({ supabaseUserId: USER, orgId: "org-1", orgSlug: "waffles", role: "admin" });
  });
});
