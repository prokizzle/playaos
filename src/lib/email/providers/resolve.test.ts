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

vi.mock("nodemailer", () => ({
  default: {
    createTransport: vi.fn().mockReturnValue({ sendMail: vi.fn() }),
  },
}));

vi.stubEnv("RESEND_API_KEY", "re_fallback_key");

import { decryptCredentials } from "@/lib/crypto/integration";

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

  it("throws PlanLimitError when org is not found (defaults to free plan)", async () => {
    // Exercises `org?.plan ?? "free"` falsy branch and `PLANS[planId] ?? PLANS.free` truthy
    mockOrgFindFirst.mockResolvedValue(null);

    await expect(getEmailProvider("org-1")).rejects.toThrow(/plan/i);
  });

  it("falls back to Resend for unknown plan (PLANS[planId] is undefined, uses PLANS.free as config)", async () => {
    // Exercises `PLANS[planId] ?? PLANS.free` falsy branch (unknown plan → PLANS.free config)
    // planId !== "free" so the free-plan guard is skipped; falls through to integration lookup
    mockOrgFindFirst.mockResolvedValue({ plan: "unknown_enterprise_plan" });
    mockFindFirst.mockResolvedValue(null);

    const provider = await getEmailProvider("org-1");
    expect(provider.name).toBe("resend");
  });

  it("returns smtp provider for paid org with smtp integration", async () => {
    // Exercises the `case "smtp"` branch in instantiateProvider
    vi.mocked(decryptCredentials).mockReturnValue({
      host: "smtp.example.com",
      port: 587,
      secure: false,
      user: "user@example.com",
      pass: "password",
    } as unknown as ReturnType<typeof decryptCredentials>);

    mockOrgFindFirst.mockResolvedValue({ plan: "camp" });
    mockFindFirst.mockResolvedValue({
      provider: "smtp",
      credentials: "encrypted_smtp_blob",
      isActive: true,
    });

    const provider = await getEmailProvider("org-1");
    expect(provider.name).toBe("smtp");
  });

  it("throws for unknown provider type", async () => {
    // Exercises the `default: throw new Error(...)` branch in instantiateProvider
    vi.mocked(decryptCredentials).mockReturnValue({ apiKey: "key" } as unknown as ReturnType<
      typeof decryptCredentials
    >);

    mockOrgFindFirst.mockResolvedValue({ plan: "camp" });
    mockFindFirst.mockResolvedValue({
      provider: "unknown_provider",
      credentials: "encrypted_blob",
      isActive: true,
    });

    await expect(getEmailProvider("org-1")).rejects.toThrow("Unknown email provider");
  });

  it("throws when RESEND_API_KEY is not set for fallback", async () => {
    // Exercises the `if (!key) throw` branch in getFallbackResend
    vi.stubEnv("RESEND_API_KEY", "");
    mockOrgFindFirst.mockResolvedValue({ plan: "camp" });
    mockFindFirst.mockResolvedValue(null);

    await expect(getEmailProvider("org-1")).rejects.toThrow("RESEND_API_KEY");
  });
});
