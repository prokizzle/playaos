// @vitest-environment node
import type { PlayaOSClient } from "@playaos/api-client";
import { describe, expect, it, vi } from "vitest";

import { buildAccountsDomain } from "./accounts";

describe("account review facade", () => {
  it("maps exact duplicate pairs and attention reasons without exposing auth identities", async () => {
    const a = {
      id: "a",
      firstName: "Jane",
      lastName: "Doe",
      email: "a@test.invalid",
      role: "member",
      status: "active",
      supabaseUserId: "auth-a",
      createdAt: "2026-10-08",
      provider: "google",
      lastSignIn: null,
      applicationCount: 1,
      campYears: [2026],
      campYearCount: 1,
    };
    const api = {
      page: vi.fn().mockResolvedValue({
        duplicates: [{ normalizedName: "jane doe", distance: 0, profiles: [a, { ...a, id: "b" }, { ...a, id: "c" }] }],
        needsAttention: [{ ...a, category: "registered-member" }],
        orphans: [{ id: "orphan", email: null, createdAt: null, provider: null }],
      }),
      operate: vi.fn().mockResolvedValue({ success: true }),
    };
    const domain = buildAccountsDomain(() => ({ admin: { accounts: api } }) as unknown as PlayaOSClient);
    const page = await domain.page();
    expect(page.duplicates).toHaveLength(3);
    expect(page.duplicates[0]).toMatchObject({
      confidence: "high",
      profiles: [{ id: "a", campYearCount: 1 }, { id: "b" }],
    });
    expect(page.duplicates[0].profiles[0]).not.toHaveProperty("supabaseUserId");
    expect(page.needsAttention[0]).toMatchObject({ reason: "member_registered" });
    await domain.operate({ action: "merge", primaryId: "a", duplicateId: "b" });
    expect(api.operate).toHaveBeenCalledWith({ action: "merge", primaryId: "a", duplicateId: "b" });
  });
});
