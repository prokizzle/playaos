import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockValidate = vi.fn();

vi.mock("@playa-os/db", () => ({
  validateApiKey: (raw: string) => mockValidate(raw),
  InvalidApiKeyError: class extends Error {
    constructor(msg = "Invalid") {
      super(msg);
      this.name = "InvalidApiKeyError";
    }
  },
  InsufficientScopeError: class extends Error {
    constructor(scope: string) {
      super(`API key missing required scope: ${scope}`);
      this.name = "InsufficientScopeError";
    }
  },
}));

import { getApiKeyContext, MissingApiKeyError, withScope } from "./auth";

const ORIGINAL_ENV = process.env.PLAYAOS_API_KEY;

describe("getApiKeyContext", () => {
  beforeEach(() => {
    mockValidate.mockReset();
    delete process.env.PLAYAOS_API_KEY;
  });

  afterEach(() => {
    if (ORIGINAL_ENV !== undefined) process.env.PLAYAOS_API_KEY = ORIGINAL_ENV;
    else delete process.env.PLAYAOS_API_KEY;
  });

  it("throws MissingApiKeyError when env var is unset", async () => {
    await expect(getApiKeyContext()).rejects.toThrow(MissingApiKeyError);
    expect(mockValidate).not.toHaveBeenCalled();
  });

  it("delegates to validateApiKey when env var is present", async () => {
    process.env.PLAYAOS_API_KEY = "pk_live_abc";
    mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: ["members:read"], keyId: "k1" });

    const ctx = await getApiKeyContext();

    expect(ctx).toEqual({ orgId: "org-1", scopes: ["members:read"], keyId: "k1" });
    expect(mockValidate).toHaveBeenCalledWith("pk_live_abc");
  });
});

describe("withScope", () => {
  beforeEach(() => {
    mockValidate.mockReset();
    process.env.PLAYAOS_API_KEY = "pk_live_abc";
  });

  afterEach(() => {
    if (ORIGINAL_ENV !== undefined) process.env.PLAYAOS_API_KEY = ORIGINAL_ENV;
    else delete process.env.PLAYAOS_API_KEY;
  });

  it("calls handler when scope is present", async () => {
    mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: ["members:read"], keyId: "k1" });
    const handler = vi.fn().mockResolvedValue("ok");

    const result = await withScope("members:read", handler);

    expect(result).toBe("ok");
    expect(handler).toHaveBeenCalledWith({ orgId: "org-1", scopes: ["members:read"], keyId: "k1" });
  });

  it("throws InsufficientScopeError when scope is missing", async () => {
    mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: ["dues:read"], keyId: "k1" });
    const handler = vi.fn();

    await expect(withScope("members:read", handler)).rejects.toThrow(/members:read/);
    expect(handler).not.toHaveBeenCalled();
  });
});
