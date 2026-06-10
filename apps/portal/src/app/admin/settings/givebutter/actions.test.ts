import { beforeEach, describe, expect, it, vi } from "vitest";

const mockFindFirst = vi.hoisted(() => vi.fn());
const mockInsertValues = vi.hoisted(() => vi.fn());
const mockOnConflictDoUpdate = vi.hoisted(() => vi.fn());

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: vi.fn().mockResolvedValue({
    orgId: "org-1",
    profileId: "admin-user",
    userId: "admin-user",
    role: "admin",
    email: "admin@test.com",
  }),
}));

vi.mock("@playa-os/db/client", () => ({
  db: {
    insert: () => ({
      values: (...args: unknown[]) => {
        mockInsertValues(...args);
        return {
          onConflictDoUpdate: (...conflictArgs: unknown[]) => mockOnConflictDoUpdate(...conflictArgs),
        };
      },
    }),
    query: {
      feeTiers: { findFirst: vi.fn() },
      givebutterIntegrations: { findFirst: vi.fn() },
      profiles: { findFirst: mockFindFirst },
    },
  },
}));

vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: {
    settingsGivebutter: vi.fn(),
  },
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
}));

import { invalidate } from "@playa-os/portal-infra/cache";
import { logError } from "@playa-os/portal-infra/errors/logger";

import { saveApiKey } from "./actions";

const FINANCE_ERROR_MESSAGE = "Finance role required.";
const WEBHOOK_SECRET_ERROR_MESSAGE = "Webhook secret is required";

function credentialsForm(apiKey = " gb_live_123 ", webhookSecret = " whsec_123 "): FormData {
  const formData = new FormData();
  formData.set("apiKey", apiKey);
  formData.set("webhookSecret", webhookSecret);
  return formData;
}

describe("saveApiKey", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFindFirst.mockResolvedValue({
      role: "admin",
      adminRoles: ["finance"],
      isDeveloper: false,
    });
    mockOnConflictDoUpdate.mockResolvedValue(undefined);
  });

  it("stores both credentials and invalidates settings", async () => {
    await saveApiKey(credentialsForm());

    expect(mockInsertValues).toHaveBeenCalledWith({
      orgId: "org-1",
      apiKey: "gb_live_123",
      webhookSecret: "whsec_123",
    });
    expect(mockOnConflictDoUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        set: expect.objectContaining({
          apiKey: "gb_live_123",
          webhookSecret: "whsec_123",
        }),
      }),
    );
    expect(invalidate.settingsGivebutter).toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it("refuses to create an active integration without a webhook secret", async () => {
    const formData = credentialsForm("gb_live_123", " ");

    await saveApiKey(formData);

    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(invalidate.settingsGivebutter).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: WEBHOOK_SECRET_ERROR_MESSAGE }), {
      action: "saveApiKey",
    });
  });

  it("refuses non-finance admins before mutating credentials", async () => {
    mockFindFirst.mockResolvedValueOnce({
      role: "admin",
      adminRoles: ["membership"],
      isDeveloper: false,
    });

    await saveApiKey(credentialsForm());

    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(invalidate.settingsGivebutter).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: FINANCE_ERROR_MESSAGE }), {
      action: "saveApiKey",
    });
  });
});
