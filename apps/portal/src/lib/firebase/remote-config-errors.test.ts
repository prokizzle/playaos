import { describe, expect, it } from "vitest";

import { isTransientRemoteConfigFailure } from "@/lib/firebase/remote-config-errors";

describe("isTransientRemoteConfigFailure", () => {
  it("returns false for null, primitives, and objects without a string code", () => {
    expect(isTransientRemoteConfigFailure(null)).toBe(false);
    expect(isTransientRemoteConfigFailure(undefined)).toBe(false);
    expect(isTransientRemoteConfigFailure("network")).toBe(false);
    expect(isTransientRemoteConfigFailure(42)).toBe(false);
    expect(isTransientRemoteConfigFailure({})).toBe(false);
    expect(isTransientRemoteConfigFailure({ code: 404 })).toBe(false);
  });

  it("returns true for network and fetch-timeout codes", () => {
    expect(isTransientRemoteConfigFailure({ code: "network-request-failed" })).toBe(true);
    expect(isTransientRemoteConfigFailure({ code: "remote-config/fetch-timeout" })).toBe(true);
    expect(isTransientRemoteConfigFailure({ code: "remote-config/throttled" })).toBe(true);
    expect(isTransientRemoteConfigFailure({ code: "remoteconfig/fetch-timeout" })).toBe(true);
    expect(isTransientRemoteConfigFailure({ code: "remoteconfig/throttled" })).toBe(true);
  });

  it("returns false for other remote-config codes so unexpected failures surface", () => {
    expect(isTransientRemoteConfigFailure({ code: "remote-config/internal" })).toBe(false);
  });

  it("uses message heuristics only when code is absent", () => {
    expect(isTransientRemoteConfigFailure(new Error("Failed to fetch"))).toBe(true);
    expect(isTransientRemoteConfigFailure(new Error("Network error"))).toBe(true);
    expect(isTransientRemoteConfigFailure(new Error("Something broke"))).toBe(false);
    expect(isTransientRemoteConfigFailure({ code: "custom/internal", message: "Failed to fetch" })).toBe(false);
  });
});
