import { beforeEach, describe, expect, it, vi } from "vitest";

const { fetchAndActivateMock, getBooleanMock, getFirebaseRemoteConfigMock, logWarningMock } = vi.hoisted(() => ({
  fetchAndActivateMock: vi.fn(),
  getBooleanMock: vi.fn(),
  getFirebaseRemoteConfigMock: vi.fn(),
  logWarningMock: vi.fn(),
}));

vi.mock("firebase/remote-config", () => ({
  fetchAndActivate: fetchAndActivateMock,
  getBoolean: getBooleanMock,
}));

vi.mock("@/lib/firebase/config", () => ({
  getFirebaseRemoteConfig: getFirebaseRemoteConfigMock,
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logWarning: logWarningMock,
}));

describe("initializeFeatureFlags", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
  });

  it("returns false without warning for transient Remote Config fetch failures", async () => {
    const remoteConfig = {};
    getFirebaseRemoteConfigMock.mockReturnValue(remoteConfig);
    fetchAndActivateMock.mockRejectedValue(new Error("Failed to fetch"));

    const { initializeFeatureFlags } = await import("@/lib/firebase/feature-flags");
    await expect(initializeFeatureFlags()).resolves.toBe(false);

    expect(fetchAndActivateMock).toHaveBeenCalledWith(remoteConfig);
    expect(logWarningMock).not.toHaveBeenCalled();
  });

  it("warns for unexpected Remote Config failures", async () => {
    getFirebaseRemoteConfigMock.mockReturnValue({});
    fetchAndActivateMock.mockRejectedValue({ code: "remote-config/internal", message: "Internal error" });

    const { initializeFeatureFlags } = await import("@/lib/firebase/feature-flags");
    await expect(initializeFeatureFlags()).resolves.toBe(false);

    expect(logWarningMock).toHaveBeenCalledWith("Failed to fetch feature flags", {
      action: "initializeFeatureFlags",
      extra: { error: "[object Object]" },
    });
  });
});
