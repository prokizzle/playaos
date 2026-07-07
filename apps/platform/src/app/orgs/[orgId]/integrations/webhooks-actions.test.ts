import { beforeEach, describe, expect, it, vi } from "vitest";

const { requirePlatformUser, requireOrgAccess, epFindMany, insertReturning, updateReturning } = vi.hoisted(() => ({
  requirePlatformUser: vi.fn(),
  requireOrgAccess: vi.fn(),
  epFindMany: vi.fn(),
  insertReturning: vi.fn(),
  updateReturning: vi.fn(),
}));

vi.mock("@/lib/platform-auth", () => ({ requirePlatformUser, requireOrgAccess }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

vi.mock("@playa-os/db", () => ({
  dbAdmin: {
    query: {
      outboundWebhookEndpoints: { findMany: (...a: unknown[]) => epFindMany(...a) },
      outboundWebhookDeliveries: { findMany: vi.fn(() => Promise.resolve([])) },
    },
    insert: vi.fn(() => ({ values: vi.fn(() => ({ returning: (...a: unknown[]) => insertReturning(...a) })) })),
    update: vi.fn(() => ({
      set: vi.fn(() => ({ where: vi.fn(() => ({ returning: (...a: unknown[]) => updateReturning(...a) })) })),
    })),
    delete: vi.fn(() => ({ where: vi.fn(() => Promise.resolve()) })),
  },
  outboundWebhookEndpoints: {},
  outboundWebhookDeliveries: {},
}));

vi.mock("drizzle-orm", () => ({ and: vi.fn(), desc: vi.fn(), eq: vi.fn() }));

import { createWebhookAction, listWebhooksAction } from "./webhooks-actions";

const ORG = "00000000-0000-4000-8000-000000000001";

beforeEach(() => {
  vi.clearAllMocks();
  requirePlatformUser.mockResolvedValue({ id: "caller-supa" });
  requireOrgAccess.mockResolvedValue({ id: ORG, name: "BRC", slug: "brc" });
});

describe("listWebhooksAction", () => {
  it("lists endpoints and never exposes the secret column", async () => {
    epFindMany.mockResolvedValue([{ id: "e1", url: "https://x.test", eventFilters: [], isActive: true }]);
    const result = await listWebhooksAction(ORG);
    expect(result).toMatchObject({ success: true });
    expect(JSON.stringify(result)).not.toContain("secret");
    expect(epFindMany.mock.calls[0][0].columns.secret).toBeUndefined();
  });

  it("returns not_authorized when requireOrgAccess returns null", async () => {
    requireOrgAccess.mockResolvedValue(null);
    await expect(listWebhooksAction(ORG)).resolves.toEqual({ success: false, error: "not_authorized" });
  });
});

describe("createWebhookAction", () => {
  it("creates an https endpoint and returns the secret ONCE", async () => {
    insertReturning.mockResolvedValue([
      { id: "e1", url: "https://x.test/hook", eventFilters: ["application.approved"], isActive: true },
    ]);
    const result = await createWebhookAction(ORG, {
      url: "https://x.test/hook",
      eventFilters: ["application.approved", " application.approved "],
    });
    expect(result).toMatchObject({ success: true });
    if (result.success) expect(result.secret).toMatch(/^whsec_/);
  });

  it("rejects non-https URLs and does not write", async () => {
    const result = await createWebhookAction(ORG, { url: "http://x.test/hook", eventFilters: [] });
    expect(result).toMatchObject({ success: false });
    expect(insertReturning).not.toHaveBeenCalled();
  });
});
