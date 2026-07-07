import { beforeEach, describe, expect, it, vi } from "vitest";

const mockDelete = vi.hoisted(() => vi.fn());
const mockInsert = vi.hoisted(() => vi.fn());
const mockUpdate = vi.hoisted(() => vi.fn());
const mockFindFirst = vi.hoisted(() => vi.fn());
const mockTransaction = vi.hoisted(() => vi.fn());
const mockRequireAdminContext = vi.hoisted(() => vi.fn());
const mockEncryptCredentials = vi.hoisted(() => vi.fn());

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    delete: mockDelete,
    insert: mockInsert,
    update: mockUpdate,
    transaction: mockTransaction,
    query: { orgIntegrations: { findFirst: mockFindFirst } },
  },
}));

vi.mock("@playa-os/db/schema", () => ({
  orgIntegrations: {},
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: mockRequireAdminContext,
}));

vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: { adminEmailSettings: vi.fn() },
}));

vi.mock("@playa-os/portal-infra/crypto/integration", () => ({
  encryptCredentials: mockEncryptCredentials,
}));

vi.mock("@playa-os/portal-infra/errors/handler", () => ({
  withErrorHandling: vi.fn(async (fn: () => Promise<unknown>) => {
    try {
      const data = await fn();
      return { success: true, data };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : "Unknown error" };
    }
  }),
}));

vi.mock("drizzle-orm", () => ({
  and: vi.fn(),
  eq: vi.fn(),
}));

import { saveCampaignsIntegration, saveTransactionalProvider } from "./actions";

const ORG_ID = "org-1";

function makeCtx() {
  return {
    orgId: ORG_ID,
    profileId: "user-1",
    userId: "user-1",
    clerkUserId: "clerk-1",
    clerkOrgId: "co-1",
    role: "admin",
    email: "a@b.com",
  };
}

function makeForm(fields: Record<string, string>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

function setupDelete() {
  const where = vi.fn().mockResolvedValue(undefined);
  mockDelete.mockReturnValue({ where });
  return { where };
}

function setupTransaction() {
  mockTransaction.mockImplementation(async (fn: (tx: unknown) => Promise<void>) => {
    const tx = {
      delete: vi.fn().mockReturnValue({ where: vi.fn().mockResolvedValue(undefined) }),
      insert: vi.fn().mockReturnValue({ values: vi.fn().mockResolvedValue(undefined) }),
    };
    await fn(tx);
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mockRequireAdminContext.mockResolvedValue(makeCtx());
  mockEncryptCredentials.mockReturnValue("encrypted");
});

describe("saveTransactionalProvider", () => {
  it("deletes existing row and inserts resend row when valid key provided", async () => {
    setupDelete();
    setupTransaction();
    const result = await saveTransactionalProvider(makeForm({ provider: "resend", apiKey: "re_key" }));
    expect(result.success).toBe(true);
    expect(mockEncryptCredentials).toHaveBeenCalledWith({ apiKey: "re_key" });
  });

  it("returns error when resend key is missing", async () => {
    const result = await saveTransactionalProvider(makeForm({ provider: "resend", apiKey: "" }));
    expect(result.success).toBe(false);
    expect((result as { error: string }).error).toContain("Resend API key is required");
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it("validates all SMTP fields required", async () => {
    const result = await saveTransactionalProvider(
      makeForm({ provider: "smtp", smtpHost: "smtp.example.com", smtpPort: "587", smtpUser: "user" }),
    );
    expect(result.success).toBe(false);
    expect((result as { error: string }).error).toContain("All SMTP fields are required");
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it("validates SMTP port must be a positive integer", async () => {
    const result = await saveTransactionalProvider(
      makeForm({ provider: "smtp", smtpHost: "h", smtpPort: "abc", smtpUser: "u", smtpPass: "p" }),
    );
    expect(result.success).toBe(false);
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it("saves SMTP with secure=true when port is 465", async () => {
    setupTransaction();
    await saveTransactionalProvider(
      makeForm({ provider: "smtp", smtpHost: "h", smtpPort: "465", smtpUser: "u", smtpPass: "p" }),
    );
    expect(mockEncryptCredentials).toHaveBeenCalledWith(expect.objectContaining({ secure: true, port: 465 }));
  });

  it("saves SMTP with secure=false for non-465 port", async () => {
    setupTransaction();
    await saveTransactionalProvider(
      makeForm({ provider: "smtp", smtpHost: "h", smtpPort: "587", smtpUser: "u", smtpPass: "p" }),
    );
    expect(mockEncryptCredentials).toHaveBeenCalledWith(expect.objectContaining({ secure: false, port: 587 }));
  });

  it("only deletes (no insert) when provider is default", async () => {
    setupTransaction();
    const result = await saveTransactionalProvider(makeForm({ provider: "default" }));
    expect(result.success).toBe(true);
    expect(mockEncryptCredentials).not.toHaveBeenCalled();
  });
});

describe("saveCampaignsIntegration", () => {
  it("deletes campaigns row when disabled", async () => {
    setupDelete();
    const result = await saveCampaignsIntegration(makeForm({ enabled: "false" }));
    expect(result.success).toBe(true);
    expect(mockDelete).toHaveBeenCalled();
  });

  it("inserts campaigns row when enabled with new api key", async () => {
    setupTransaction();
    const result = await saveCampaignsIntegration(makeForm({ enabled: "true", apiKey: "brevo_key" }));
    expect(result.success).toBe(true);
    expect(mockEncryptCredentials).toHaveBeenCalledWith({ apiKey: "brevo_key" });
  });

  it("errors when enabled with no key and no existing row", async () => {
    mockFindFirst.mockResolvedValue(undefined);
    const result = await saveCampaignsIntegration(makeForm({ enabled: "true", apiKey: "" }));
    expect(result.success).toBe(false);
    expect((result as { error: string }).error).toContain("Brevo API key is required");
  });

  it("reactivates existing row when enabled with no key and row exists", async () => {
    mockFindFirst.mockResolvedValue({ id: "existing" });
    const mockWhere = vi.fn().mockResolvedValue(undefined);
    const mockSet = vi.fn().mockReturnValue({ where: mockWhere });
    mockUpdate.mockReturnValue({ set: mockSet });

    const result = await saveCampaignsIntegration(makeForm({ enabled: "true", apiKey: "" }));
    expect(result.success).toBe(true);
    expect(mockUpdate).toHaveBeenCalled();
    expect(mockSet).toHaveBeenCalledWith({ isActive: true });
    expect(mockTransaction).not.toHaveBeenCalled();
  });
});
