import { beforeEach, describe, expect, it, vi } from "vitest";

const mockFindFirst = vi.hoisted(() => vi.fn());
const mockTxFindMany = vi.hoisted(() => vi.fn());
const mockUpdate = vi.hoisted(() => vi.fn());
const mockTransaction = vi.hoisted(() => vi.fn());
const mockRequireAdminContext = vi.hoisted(() => vi.fn());
const mockUpsertVaultSecret = vi.hoisted(() => vi.fn());
const mockDeleteVaultSecret = vi.hoisted(() => vi.fn());
const mockTxDeleteWhere = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
const mockTxInsertValues = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));

vi.mock("@playa-os/db", () => ({
  upsertVaultSecret: (...args: unknown[]) => mockUpsertVaultSecret(...args),
  deleteVaultSecret: (...args: unknown[]) => mockDeleteVaultSecret(...args),
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    update: mockUpdate,
    transaction: mockTransaction,
    query: { orgIntegrations: { findFirst: mockFindFirst } },
  },
}));

vi.mock("@playa-os/db/schema", () => ({ orgIntegrations: {} }));

vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: mockRequireAdminContext }));

vi.mock("@playa-os/portal-infra/cache", () => ({ invalidate: { adminEmailSettings: vi.fn() } }));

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

vi.mock("drizzle-orm", () => ({ and: vi.fn(), eq: vi.fn() }));

import { saveCampaignsIntegration, saveTransactionalProvider } from "./actions";

const ORG_ID = "org-1";

function makeCtx() {
  return { orgId: ORG_ID, profileId: "user-1", userId: "user-1", role: "admin", email: "a@b.com" };
}

function makeForm(fields: Record<string, string>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

// Transaction mock: tx exposes the surface the actions use — query.findMany (purge),
// delete, insert.
function setupTransaction() {
  mockTransaction.mockImplementation(async (fn: (tx: unknown) => Promise<void>) => {
    const tx = {
      query: { orgIntegrations: { findMany: mockTxFindMany } },
      delete: vi.fn().mockReturnValue({ where: mockTxDeleteWhere }),
      insert: vi.fn().mockReturnValue({ values: mockTxInsertValues }),
    };
    await fn(tx);
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mockRequireAdminContext.mockResolvedValue(makeCtx());
  mockUpsertVaultSecret.mockResolvedValue("vault-id");
  mockTxFindMany.mockResolvedValue([]);
});

describe("saveTransactionalProvider", () => {
  it("replaces with a resend row via Vault when a valid key is provided", async () => {
    setupTransaction();
    const result = await saveTransactionalProvider(makeForm({ provider: "resend", apiKey: "re_key" }));
    expect(result.success).toBe(true);
    expect(mockUpsertVaultSecret).toHaveBeenCalledWith({ apiKey: "re_key" }, expect.anything());
    expect(mockTxInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({ provider: "resend", credentialsVaultId: "vault-id" }),
    );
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
    expect(mockUpsertVaultSecret).toHaveBeenCalledWith(
      expect.objectContaining({ secure: true, port: 465 }),
      expect.anything(),
    );
  });

  it("saves SMTP with secure=false for non-465 port", async () => {
    setupTransaction();
    await saveTransactionalProvider(
      makeForm({ provider: "smtp", smtpHost: "h", smtpPort: "587", smtpUser: "u", smtpPass: "p" }),
    );
    expect(mockUpsertVaultSecret).toHaveBeenCalledWith(
      expect.objectContaining({ secure: false, port: 587 }),
      expect.anything(),
    );
  });

  it("only purges/deletes (no insert) when provider is default", async () => {
    setupTransaction();
    const result = await saveTransactionalProvider(makeForm({ provider: "default" }));
    expect(result.success).toBe(true);
    expect(mockUpsertVaultSecret).not.toHaveBeenCalled();
    expect(mockTxInsertValues).not.toHaveBeenCalled();
  });

  it("deletes the old Vault secret when replacing an existing integration", async () => {
    setupTransaction();
    mockTxFindMany.mockResolvedValue([{ credentialsVaultId: "old-secret" }]);
    await saveTransactionalProvider(makeForm({ provider: "resend", apiKey: "re_key" }));
    expect(mockDeleteVaultSecret).toHaveBeenCalledWith("old-secret", expect.anything());
  });
});

describe("saveCampaignsIntegration", () => {
  it("deletes the campaigns row and its Vault secret when disabled", async () => {
    setupTransaction();
    mockTxFindMany.mockResolvedValue([{ credentialsVaultId: "old-secret" }]);
    const result = await saveCampaignsIntegration(makeForm({ enabled: "false" }));
    expect(result.success).toBe(true);
    expect(mockDeleteVaultSecret).toHaveBeenCalledWith("old-secret", expect.anything());
  });

  it("inserts a campaigns row via Vault when enabled with a new api key", async () => {
    setupTransaction();
    const result = await saveCampaignsIntegration(makeForm({ enabled: "true", apiKey: "brevo_key" }));
    expect(result.success).toBe(true);
    expect(mockUpsertVaultSecret).toHaveBeenCalledWith({ apiKey: "brevo_key" }, expect.anything());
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
    expect(mockSet).toHaveBeenCalledWith({ isActive: true });
    expect(mockTransaction).not.toHaveBeenCalled();
  });
});
