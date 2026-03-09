import { describe, expect, it, vi } from "vitest";

const { mockFindFirst, mockOrgFindFirst } = vi.hoisted(() => ({
  mockFindFirst: vi.fn(),
  mockOrgFindFirst: vi.fn(),
}));

vi.mock("@/lib/drizzle", () => ({
  db: {
    query: {
      orgIntegrations: { findFirst: mockFindFirst },
      organizations: { findFirst: mockOrgFindFirst },
    },
  },
}));

vi.mock("@/lib/drizzle/schema/schema", () => ({
  orgIntegrations: {},
  organizations: {},
}));

vi.mock("@/lib/crypto/integration", () => ({
  decryptCredentials: vi.fn().mockReturnValue({ apiKey: "re_decrypted" }),
}));

vi.mock("resend", () => ({
  Resend: class {
    emails = { send: vi.fn() };
  },
}));

vi.mock("@/lib/email/resend-client", () => ({
  enqueueResend: <T>(fn: () => Promise<T>) => fn(),
}));

vi.stubEnv("RESEND_API_KEY", "re_fallback_key");

import { getEmailProvider } from "./resolve";

describe("getEmailProvider", () => {
  it("returns platform provider when orgId is null and a platform row exists", async () => {
    mockFindFirst.mockResolvedValue({
      provider: "resend",
      credentials: "encrypted_blob",
      isActive: true,
    });

    const provider = await getEmailProvider(null);
    expect(provider.name).toBe("resend");
  });

  it("falls back to env-var Resend when no platform row exists", async () => {
    mockFindFirst.mockResolvedValue(null);

    const provider = await getEmailProvider(null);
    expect(provider.name).toBe("resend");
  });

  it("throws PlanLimitError for free org", async () => {
    mockOrgFindFirst.mockResolvedValue({ plan: "free" });

    await expect(getEmailProvider("org-1")).rejects.toThrow(/plan/i);
  });

  it("returns org-configured provider for paid org", async () => {
    mockOrgFindFirst.mockResolvedValue({ plan: "camp" });
    mockFindFirst.mockResolvedValue({
      provider: "resend",
      credentials: "encrypted_blob",
      isActive: true,
    });

    const provider = await getEmailProvider("org-1");
    expect(provider.name).toBe("resend");
  });

  it("falls back to env-var Resend for paid org with no integration", async () => {
    mockOrgFindFirst.mockResolvedValue({ plan: "camp" });
    mockFindFirst.mockResolvedValue(null);

    const provider = await getEmailProvider("org-1");
    expect(provider.name).toBe("resend");
  });
});
