import { beforeEach, describe, expect, it, vi } from "vitest";

const mockFindFirst = vi.hoisted(() => vi.fn());
const connectGivebutter = vi.hoisted(() => vi.fn());
const getGivebutterSecrets = vi.hoisted(() => vi.fn());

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
  dbAdmin: {
    query: {
      feeTiers: { findFirst: vi.fn() },
      givebutterIntegrations: { findFirst: vi.fn() },
      profiles: { findFirst: mockFindFirst },
    },
  },
}));

vi.mock("@playa-os/portal-data/givebutter/connect", () => ({
  connectGivebutterIntegration: (...args: unknown[]) => connectGivebutter(...args),
}));

vi.mock("@playa-os/portal-data/givebutter/credentials", () => ({
  getGivebutterSecrets: (...args: unknown[]) => getGivebutterSecrets(...args),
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

import { saveApiKey, triggerManualSync } from "./actions";

const FINANCE_ERROR_MESSAGE = "Finance role required.";
const API_KEY_ERROR_MESSAGE = "API key is required";

function apiKeyForm(apiKey = " gb_live_123 ", widgetAccountId = " acct-1 "): FormData {
  const formData = new FormData();
  formData.set("apiKey", apiKey);
  formData.set("widgetAccountId", widgetAccountId);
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
    connectGivebutter.mockResolvedValue(undefined);
  });

  it("provisions the integration with the trimmed api key and invalidates settings", async () => {
    await saveApiKey(apiKeyForm());

    expect(connectGivebutter).toHaveBeenCalledWith({
      orgId: "org-1",
      apiKey: "gb_live_123",
      widgetAccountId: "acct-1",
    });
    expect(invalidate.settingsGivebutter).toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it("refuses a missing api key before provisioning", async () => {
    await saveApiKey(apiKeyForm(" "));

    expect(connectGivebutter).not.toHaveBeenCalled();
    expect(invalidate.settingsGivebutter).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: API_KEY_ERROR_MESSAGE }), {
      action: "saveApiKey",
    });
  });

  it("refuses a missing widget account ID before provisioning", async () => {
    await saveApiKey(apiKeyForm(" gb_live_123 ", " "));

    expect(connectGivebutter).not.toHaveBeenCalled();
    expect(invalidate.settingsGivebutter).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({ message: "Givebutter Widget Account ID is required" }),
      { action: "saveApiKey" },
    );
  });

  it("refuses non-finance admins before provisioning", async () => {
    mockFindFirst.mockResolvedValueOnce({
      role: "admin",
      adminRoles: ["membership"],
      isDeveloper: false,
    });

    await saveApiKey(apiKeyForm());

    expect(connectGivebutter).not.toHaveBeenCalled();
    expect(invalidate.settingsGivebutter).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: FINANCE_ERROR_MESSAGE }), {
      action: "saveApiKey",
    });
  });
});

describe("triggerManualSync", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFindFirst.mockResolvedValue({ role: "admin", adminRoles: ["finance"], isDeveloper: false });
  });

  it("invalidates settings when the api key resolves from Vault", async () => {
    getGivebutterSecrets.mockResolvedValue({ apiKey: "gb_live_123", webhookSecret: "whsec" });

    await triggerManualSync();

    expect(getGivebutterSecrets).toHaveBeenCalledWith("org-1");
    expect(invalidate.settingsGivebutter).toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it("errors when no integration secret is configured", async () => {
    getGivebutterSecrets.mockResolvedValue(null);

    await triggerManualSync();

    expect(invalidate.settingsGivebutter).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: "API key not configured" }), {
      action: "triggerManualSync",
    });
  });
});
