import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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

import { getEmailProvider, getOrgEmailSender } from "./resolve";
import { SesProvider } from "./ses";

describe("getOrgEmailSender", () => {
  it("keeps a camp's explicitly configured Resend sender on Resend during retries", async () => {
    mockOrgFindFirst.mockResolvedValueOnce({ name: "Camp", settings: {} });
    mockFindFirst.mockResolvedValueOnce({
      provider: "resend",
      credentialsVaultId: null,
      credentials: { apiKey: "re_camp", fromAddress: "mail@camp.example", fromName: "Camp Mail" },
    });
    const sender = await getOrgEmailSender("org-1");
    expect(sender.provider.name).toBe("resend");
    expect(sender.provider.requiresDirectSend).toBe(true);
    expect(sender.from).toBe("Camp Mail <mail@camp.example>");
  });
  const org = (over: Record<string, unknown> = {}) => ({
    name: "BRC Pickleball Club",
    contactEmail: "hello@brcpickle.org",
    settings: {},
    ...over,
  });

  beforeEach(() => {
    process.env.EMAIL_FROM = "env@wrong.example";
    process.env.EMAIL_FROM_NAME = "Env Name";
  });

  afterEach(() => {
    delete process.env.EMAIL_FROM;
    delete process.env.EMAIL_FROM_NAME;
    mockFindFirst.mockReset();
    mockOrgFindFirst.mockReset();
  });

  it("sends through the camp's SMTP server as the mailbox it logs in with, under the camp's configured name", async () => {
    mockOrgFindFirst.mockResolvedValueOnce(org({ settings: { emailFromName: "Pickle Crew" } }));
    mockFindFirst.mockResolvedValueOnce({ provider: "smtp", credentialsVaultId: "v1", credentials: null });
    mockGetVaultSecret.mockResolvedValueOnce({
      host: "smtp.brcpickle.org",
      port: 587,
      secure: false,
      user: "mail@brcpickle.org",
      pass: "p",
    });

    const sender = await getOrgEmailSender("org-1");

    expect(sender.provider.name).toBe("smtp");
    expect(sender.from).toBe("Pickle Crew <mail@brcpickle.org>");
  });

  it("uses the camp SES identity and credentials from Vault", async () => {
    mockOrgFindFirst.mockResolvedValueOnce(org({ name: "Waffles" }));
    mockFindFirst.mockResolvedValueOnce({ provider: "ses", credentialsVaultId: "camp-vault", credentials: {} });
    mockGetVaultSecret.mockResolvedValueOnce({
      fromAddress: "info@wafflecamp.com",
      region: "us-west-2",
      credentials: { accessKeyId: "camp-key", secretAccessKey: "camp-secret" },
    });
    const sender = await getOrgEmailSender("org-1");
    expect(sender.from).toBe("Waffles <info@wafflecamp.com>");
    expect(sender.provider).toMatchObject({ fromAddress: "info@wafflecamp.com", fromName: "Waffles" });
  });

  it.each([undefined, "Rowan from Waffles"])(
    "keeps initial and retry SES names identical (%s)",
    async (configuredName) => {
      const camp = org({ name: "Waffles", settings: {} });
      const integration = { provider: "ses", credentialsVaultId: "camp-vault", credentials: {} };
      const credentials = {
        fromAddress: "info@wafflecamp.com",
        ...(configuredName ? { fromName: configuredName } : {}),
      };
      mockOrgFindFirst.mockResolvedValueOnce(camp).mockResolvedValueOnce(camp);
      mockFindFirst.mockResolvedValueOnce(integration).mockResolvedValueOnce(integration);
      mockGetVaultSecret.mockResolvedValueOnce(credentials).mockResolvedValueOnce(credentials);
      const initial = await getEmailProvider("org-1");
      const retry = await getOrgEmailSender("org-1");
      const fromName = configuredName ?? "Waffles";
      expect(initial).toMatchObject({ fromName });
      expect(retry.provider).toMatchObject({ fromName });
      expect(retry.from).toBe(`${fromName} <info@wafflecamp.com>`);
    },
  );

  it("requires direct dispatch for name-only SES integrations but keeps managed fallback queueable", async () => {
    mockOrgFindFirst.mockResolvedValueOnce(org()).mockResolvedValueOnce(org());
    mockFindFirst
      .mockResolvedValueOnce({ provider: "ses", credentialsVaultId: "camp-vault", credentials: {} })
      .mockResolvedValueOnce(null);
    mockGetVaultSecret.mockResolvedValueOnce({ fromName: "Rowan from Waffles" });
    const configured = await getEmailProvider("org-1");
    const managed = await getEmailProvider("org-1");
    expect(configured).toMatchObject({ fromName: "Rowan from Waffles", requiresDirectSend: true });
    expect(managed).toMatchObject({ fromName: "BRC Pickleball Club", requiresDirectSend: false });
  });

  it("quotes a camp name that a From header cannot carry bare", async () => {
    mockOrgFindFirst.mockResolvedValueOnce(org({ name: "Camp (Oasis), BRC" }));
    mockFindFirst.mockResolvedValueOnce({
      provider: "smtp",
      credentialsVaultId: null,
      credentials: { host: "smtp.x", port: 587, secure: false, user: "mail@oasis.camp", pass: "p" },
    });

    await expect(getOrgEmailSender("org-1")).resolves.toMatchObject({
      from: '"Camp (Oasis), BRC" <mail@oasis.camp>',
    });
  });

  it("uses the managed SES sender, not the camp's server, when the SMTP login is a token rather than an address", async () => {
    mockOrgFindFirst.mockResolvedValueOnce(org());
    mockFindFirst.mockResolvedValueOnce({
      provider: "smtp",
      credentialsVaultId: null,
      credentials: { host: "smtp.sendgrid.net", port: 587, secure: false, user: "apikey", pass: "p" },
    });

    const sender = await getOrgEmailSender("org-1");

    expect(sender.provider).toBeInstanceOf(SesProvider);
    expect(sender.provider).toMatchObject({ fromName: "BRC Pickleball Club" });
    expect(sender.from).toBe("BRC Pickleball Club <info@playaos.app>");
  });

  it("never asks a camp's Resend account to send as its unverified contact email: uses the managed SES sender", async () => {
    mockOrgFindFirst.mockResolvedValueOnce(org({ contactEmail: "organizers@example.org" }));
    mockFindFirst.mockResolvedValueOnce({
      provider: "resend",
      credentialsVaultId: null,
      credentials: { apiKey: "re_1" },
    });

    const sender = await getOrgEmailSender("org-1");

    expect(sender.provider).toBeInstanceOf(SesProvider);
    expect(sender.provider).toMatchObject({ fromName: "BRC Pickleball Club" });
    expect(sender.from).toBe("BRC Pickleball Club <info@playaos.app>");
  });

  it("encodes a non-ASCII camp name for the managed SES sender", async () => {
    mockOrgFindFirst.mockResolvedValueOnce(org({ name: "Café Oasis" }));
    mockFindFirst.mockResolvedValueOnce(null);

    await expect(getOrgEmailSender("org-1")).resolves.toMatchObject({
      from: `=?UTF-8?B?${Buffer.from("Café Oasis").toString("base64")}?= <info@playaos.app>`,
    });
  });

  it("uses the managed SES sender under the camp's name when the camp has no integration", async () => {
    mockOrgFindFirst.mockResolvedValueOnce(org());
    mockFindFirst.mockResolvedValueOnce(null);

    const sender = await getOrgEmailSender("org-1");

    expect(sender.provider).toBeInstanceOf(SesProvider);
    expect(sender.provider).toMatchObject({ fromName: "BRC Pickleball Club" });
    expect(sender.from).not.toMatch(/PlayaOS|Env Name|env@wrong/);
  });

  it("ignores a configured name with a line break and uses the camp name instead", async () => {
    mockOrgFindFirst.mockResolvedValueOnce(org({ settings: { emailFromName: "Evil\r\nBcc: x@y.z" } }));
    mockFindFirst.mockResolvedValueOnce(null);

    await expect(getOrgEmailSender("org-1")).resolves.toMatchObject({
      from: "BRC Pickleball Club <info@playaos.app>",
    });
  });

  it("throws when the camp does not exist rather than sending under a default identity", async () => {
    mockOrgFindFirst.mockResolvedValueOnce(undefined);

    await expect(getOrgEmailSender("missing")).rejects.toThrow("Organization not found");
  });
});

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
