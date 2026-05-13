import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockSend } = vi.hoisted(() => ({
  mockSend: vi.fn(),
}));

vi.mock("@aws-sdk/client-appconfigdata", () => ({
  AppConfigDataClient: class {
    send = mockSend;
  },
  StartConfigurationSessionCommand: class {
    readonly _brand = "StartConfigurationSessionCommand";
  },
  GetLatestConfigurationCommand: class {
    readonly _brand = "GetLatestConfigurationCommand";
  },
}));

describe("feature-flags", () => {
  beforeEach(() => {
    vi.resetModules();
    mockSend.mockReset();
    vi.stubEnv("APPCONFIG_APP_ID", "app");
    vi.stubEnv("APPCONFIG_ENV_ID", "env");
    vi.stubEnv("APPCONFIG_PROFILE_ID", "prof");
  });

  it("getFlag returns default when key is absent", async () => {
    mockSend.mockResolvedValueOnce({ InitialConfigurationToken: "tok1" }).mockResolvedValueOnce({
      NextPollConfigurationToken: "tok2",
      Configuration: new TextEncoder().encode(JSON.stringify({})),
    });
    const { getFlag } = await import("./feature-flags");
    await expect(getFlag("missing", true)).resolves.toBe(true);
  });

  it("getFlag returns value from AppConfig JSON", async () => {
    mockSend.mockResolvedValueOnce({ InitialConfigurationToken: "tok1" }).mockResolvedValueOnce({
      NextPollConfigurationToken: "tok2",
      Configuration: new TextEncoder().encode(JSON.stringify({ beta: false })),
    });
    const { getFlag } = await import("./feature-flags");
    await expect(getFlag("beta", true)).resolves.toBe(false);
  });

  it("getOrgFlag delegates to getFlag", async () => {
    mockSend.mockResolvedValueOnce({ InitialConfigurationToken: "tok1" }).mockResolvedValueOnce({
      NextPollConfigurationToken: "tok2",
      Configuration: new TextEncoder().encode(JSON.stringify({ x: 7 })),
    });
    const { getOrgFlag } = await import("./feature-flags");
    await expect(getOrgFlag("org-1", "x", 0)).resolves.toBe(7);
  });

  it("getFeatureFlags throws when APPCONFIG_APP_ID is missing", async () => {
    vi.stubEnv("APPCONFIG_APP_ID", "");
    const { getFeatureFlags } = await import("./feature-flags");
    await expect(getFeatureFlags()).rejects.toThrow("APPCONFIG_APP_ID");
  });

  it("reuses cached config without polling again within TTL", async () => {
    mockSend.mockResolvedValueOnce({ InitialConfigurationToken: "tok1" }).mockResolvedValueOnce({
      NextPollConfigurationToken: "tok2",
      Configuration: new TextEncoder().encode(JSON.stringify({ a: 1 })),
    });
    const { getFeatureFlags } = await import("./feature-flags");
    await getFeatureFlags();
    await getFeatureFlags();
    expect(mockSend).toHaveBeenCalledTimes(2);
  });

  it("returns empty object when configuration payload is empty", async () => {
    mockSend.mockResolvedValueOnce({ InitialConfigurationToken: "tok1" }).mockResolvedValueOnce({
      NextPollConfigurationToken: "tok2",
      Configuration: undefined,
    });
    const { getFeatureFlags } = await import("./feature-flags");
    await expect(getFeatureFlags()).resolves.toEqual({});
  });
});
