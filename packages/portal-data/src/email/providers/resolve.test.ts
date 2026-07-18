import { describe, expect, it, vi } from "vitest";

const { mockFindFirst } = vi.hoisted(() => ({
  mockFindFirst: vi.fn(),
}));
const mockOrgFindFirst = vi.hoisted(() => vi.fn().mockResolvedValue(null));
const mockGetVaultSecret = vi.hoisted(() => vi.fn().mockResolvedValue(null));

vi.mock("@playa-os/db", () => ({
  getVaultSecret: (...args: unknown[]) => mockGetVaultSecret(...args),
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

import { decryptCredentials } from "@playa-os/portal-infra/crypto/integration";

import { getEmailProvider } from "./resolve";
import { SesProvider } from "./ses";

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

  it("falls back to platform-managed SES when no platform row exists", async () => {
    mockFindFirst.mockResolvedValue(null);

    const provider = await getEmailProvider(null);
    expect(provider.name).toBe("ses");
  });

  it("allows email for free orgs", async () => {
    mockFindFirst.mockResolvedValue(null);

    await expect(getEmailProvider("org-1")).resolves.toMatchObject({ name: "ses" });
  });

  it("uses the sender name stored in organization settings", async () => {
    mockOrgFindFirst.mockResolvedValueOnce({ settings: { emailFromName: "BRC Pickleball Club" } });
    mockFindFirst.mockResolvedValue(null);

    const provider = await getEmailProvider("org-1");
    expect(provider).toBeInstanceOf(SesProvider);
    expect(provider).toMatchObject({ fromName: "BRC Pickleball Club" });
  });

  it("returns an org-configured provider", async () => {
    mockFindFirst.mockResolvedValue({
      provider: "resend",
      credentials: "encrypted_blob",
      isActive: true,
    });

    const provider = await getEmailProvider("org-1");
    expect(provider.name).toBe("resend");
  });

  it("reads credentials from Vault when credentialsVaultId is set", async () => {
    mockGetVaultSecret.mockResolvedValueOnce({ apiKey: "re_from_vault" });
    mockFindFirst.mockResolvedValue({
      provider: "resend",
      credentialsVaultId: "vault-secret-1",
      credentials: {},
      isActive: true,
    });

    const provider = await getEmailProvider("org-1");
    expect(provider.name).toBe("resend");
    expect(mockGetVaultSecret).toHaveBeenCalledWith("vault-secret-1");
  });

  it("falls back to SES when the integration has no resolvable credentials", async () => {
    mockFindFirst.mockResolvedValue({ provider: "resend", credentialsVaultId: null, credentials: {}, isActive: true });

    const provider = await getEmailProvider("org-1");
    expect(provider.name).toBe("ses");
  });

  it("falls back to platform-managed SES for orgs with no integration", async () => {
    mockFindFirst.mockResolvedValue(null);

    const provider = await getEmailProvider("org-1");
    expect(provider.name).toBe("ses");
  });

  it("allows email when org configuration is missing", async () => {
    mockFindFirst.mockResolvedValue(null);

    await expect(getEmailProvider("org-1")).resolves.toMatchObject({ name: "ses" });
  });

  it("returns smtp provider for an org with smtp integration", async () => {
    // Exercises the `case "smtp"` branch in instantiateProvider
    vi.mocked(decryptCredentials).mockReturnValue({
      host: "smtp.example.com",
      port: 587,
      secure: false,
      user: "user@example.com",
      pass: "password",
    } as unknown as ReturnType<typeof decryptCredentials>);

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

    mockFindFirst.mockResolvedValue({
      provider: "unknown_provider",
      credentials: "encrypted_blob",
      isActive: true,
    });

    await expect(getEmailProvider("org-1")).rejects.toThrow("Unknown email provider");
  });

  it("does not require a Resend key for the SES fallback", async () => {
    mockFindFirst.mockResolvedValue(null);

    await expect(getEmailProvider("org-1")).resolves.toMatchObject({ name: "ses" });
  });
});
