import { describe, expect, it, vi } from "vitest";

const { mockFindFirst, mockOrgFindFirst } = vi.hoisted(() => ({
  mockFindFirst: vi.fn(),
  mockOrgFindFirst: vi.fn(),
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      orgIntegrations: { findFirst: mockFindFirst },
      organizations: { findFirst: mockOrgFindFirst },
    },
  },
}));

vi.mock(
  "@playa-os/db/schema",
  () =>
    new Proxy(
      { orgIntegrations: {}, organizations: {} },
      {
        get(target, prop) {
          if (prop in target) return target[prop as keyof typeof target];
          return {};
        },
      },
    ),
);

vi.mock("@playa-os/portal-infra/crypto/integration", () => ({
  decryptCredentials: vi.fn().mockReturnValue({ apiKey: "re_decrypted" }),
}));

vi.mock("@playa-os/portal-infra/errors/errors", () => ({
  PlanLimitError: class PlanLimitError extends Error {
    constructor({ planName }: { planName: string }) {
      super(`Your ${planName} plan allows 0 email integrations`);
    }
  },
}));

vi.mock("resend", () => ({
  Resend: class {
    emails = { send: vi.fn() };
  },
}));

vi.mock("../resend-client", () => ({
  enqueueResend: <T>(fn: () => Promise<T>) => fn(),
}));

vi.mock("nodemailer", () => ({
  default: {
    createTransport: vi.fn().mockReturnValue({ sendMail: vi.fn() }),
  },
}));

vi.stubEnv("RESEND_API_KEY", "re_fallback_key");

import { decryptCredentials } from "@playa-os/portal-infra/crypto/integration";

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

  it("throws PlanLimitError for unknown plan (coerced to free via toPlanId)", async () => {
    // toPlanId converts unrecognized DB values to "free", so the free-plan guard fires
    // and blocks email access — unknown plans should not silently get email access.
    mockOrgFindFirst.mockResolvedValue({ plan: "unknown_enterprise_plan" });

    await expect(getEmailProvider("org-1")).rejects.toThrow("Your Free plan allows 0 email integrations");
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
