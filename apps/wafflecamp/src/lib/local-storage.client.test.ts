import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/errors/logger", () => ({
  logDebug: vi.fn(),
  logError: vi.fn(),
  logInfo: vi.fn(),
  logWarning: vi.fn(),
}));

import { getLocalStorageValue, removeLocalStorageValue, setLocalStorageValue } from "./local-storage.client";

describe("setLocalStorageValue", () => {
  it("writes a value to localStorage", () => {
    setLocalStorageValue("test-key", "test-value");
    expect(window.localStorage.getItem("test-key")).toBe("test-value");
  });

  it("does not throw when localStorage.setItem throws", () => {
    vi.spyOn(window.localStorage, "setItem").mockImplementationOnce(() => {
      throw new DOMException("QuotaExceededError");
    });
    expect(() => setLocalStorageValue("key", "value")).not.toThrow();
  });
});

describe("getLocalStorageValue", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns the stored value", () => {
    window.localStorage.setItem("my-key", "my-value");
    expect(getLocalStorageValue("my-key")).toBe("my-value");
  });

  it("returns null when key does not exist", () => {
    expect(getLocalStorageValue("nonexistent")).toBeNull();
  });

  it("returns null when localStorage.getItem throws", () => {
    vi.spyOn(window.localStorage, "getItem").mockImplementationOnce(() => {
      throw new DOMException("SecurityError");
    });
    expect(getLocalStorageValue("key")).toBeNull();
  });
});

describe("removeLocalStorageValue", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("removes a stored value", () => {
    window.localStorage.setItem("test-key", "test-value");

    removeLocalStorageValue("test-key");

    expect(window.localStorage.getItem("test-key")).toBeNull();
  });

  it("does not throw when localStorage.removeItem throws", () => {
    vi.spyOn(window.localStorage, "removeItem").mockImplementationOnce(() => {
      throw new DOMException("SecurityError");
    });

    expect(() => removeLocalStorageValue("key")).not.toThrow();
  });
});
