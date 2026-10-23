import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockFetch, mockCreateClient, mockLogError, mockLogWarning } = vi.hoisted(() => ({
  mockFetch: vi.fn(),
  mockCreateClient: vi.fn(),
  mockLogError: vi.fn(),
  mockLogWarning: vi.fn(),
}));

vi.mock("next-sanity", () => ({
  createClient: mockCreateClient,
}));

vi.mock("@/lib/errors/logger", () => ({
  logError: mockLogError,
  logWarning: mockLogWarning,
}));

describe("sanity env and fetch behavior", () => {
  const originalToken = process.env.SANITY_API_READ_TOKEN;
  const restoreToken = () => {
    if (originalToken === undefined) {
      delete process.env.SANITY_API_READ_TOKEN;
      return;
    }

    process.env.SANITY_API_READ_TOKEN = originalToken;
  };

  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    mockCreateClient.mockReturnValue({ fetch: mockFetch });
    restoreToken();
  });

  afterEach(() => {
    restoreToken();
  });

  it("normalizes blank SANITY_API_READ_TOKEN to undefined", async () => {
    process.env.SANITY_API_READ_TOKEN = "   ";

    const { sanityConfig } = await import("./env");

    expect(sanityConfig.token).toBeUndefined();
  });

  it("logs a warning (not error) for unauthorized Sanity responses", async () => {
    const unauthorizedError = Object.assign(new Error("Unauthorized - Session not found"), { statusCode: 401 });
    mockFetch.mockRejectedValue(unauthorizedError);

    const { sanityFetch } = await import("./client");

    const result = await sanityFetch({ query: "*[_type == 'marketingPage'][0]" });

    expect(result).toEqual({ data: null });
    expect(mockLogWarning).toHaveBeenCalledWith(
      "Sanity request unauthorized; returning null marketing data",
      expect.objectContaining({ action: "sanityFetch" }),
    );
    expect(mockLogError).not.toHaveBeenCalled();
  });

  it("logs a warning for unauthorized errors with status field", async () => {
    const unauthorizedError = Object.assign(new Error("Request failed"), { status: 401 });
    mockFetch.mockRejectedValue(unauthorizedError);

    const { sanityFetch } = await import("./client");
    const result = await sanityFetch({ query: "*[_type == 'marketingPage'][0]" });

    expect(result).toEqual({ data: null });
    expect(mockLogWarning).toHaveBeenCalledWith(
      "Sanity request unauthorized; returning null marketing data",
      expect.objectContaining({ action: "sanityFetch" }),
    );
    expect(mockLogError).not.toHaveBeenCalled();
  });

  it("logs a warning for unauthorized message-only errors", async () => {
    mockFetch.mockRejectedValue(new Error("Unauthorized request: session not found"));

    const { sanityFetch } = await import("./client");
    const result = await sanityFetch({ query: "*[_type == 'marketingPage'][0]" });

    expect(result).toEqual({ data: null });
    expect(mockLogWarning).toHaveBeenCalledWith(
      "Sanity request unauthorized; returning null marketing data",
      expect.objectContaining({ action: "sanityFetch" }),
    );
    expect(mockLogError).not.toHaveBeenCalled();
  });

  it("logs a warning (not an error) for transient CDN failures", async () => {
    // Production shape (WAFFLES-ADMIN-9X): the CDN connect timeout surfaces as
    // `TypeError: fetch failed` with the undici detail on `cause`.
    const cause = Object.assign(
      new Error("Connect Timeout Error (attempted address: 191uu26y.apicdn.sanity.io:443, timeout: 10000ms)"),
      { name: "ConnectTimeoutError", code: "UND_ERR_CONNECT_TIMEOUT" },
    );
    mockFetch.mockRejectedValue(Object.assign(new TypeError("fetch failed"), { cause }));

    const { sanityFetch } = await import("./client");
    const result = await sanityFetch({ query: "*[_type == 'marketingPage'][0]" });

    expect(result).toEqual({ data: null });
    expect(mockLogWarning).toHaveBeenCalledWith(
      "Sanity request failed transiently; returning null marketing data",
      expect.objectContaining({ action: "sanityFetch" }),
    );
    expect(mockLogError).not.toHaveBeenCalled();
  });

  it("logs an error for non-unauthorized failures", async () => {
    mockFetch.mockRejectedValue(new Error("Network timeout"));

    const { sanityFetch } = await import("./client");
    const result = await sanityFetch({ query: "*[_type == 'marketingPage'][0]" });

    expect(result).toEqual({ data: null });
    expect(mockLogError).toHaveBeenCalledTimes(1);
    expect(mockLogWarning).not.toHaveBeenCalled();
  });

  it("logs an error when fetch rejects with a non-Error value", async () => {
    mockFetch.mockRejectedValue("plain string error");

    const { sanityFetch } = await import("./client");
    const result = await sanityFetch({ query: "*" });

    expect(result).toEqual({ data: null });
    expect(mockLogError).toHaveBeenCalledTimes(1);
    expect(mockLogWarning).not.toHaveBeenCalled();
  });

  it("returns data on successful fetch", async () => {
    mockFetch.mockResolvedValue({ title: "Home Page" });

    const { sanityFetch } = await import("./client");
    const result = await sanityFetch({ query: "*[_type == 'page'][0]" });

    expect(result).toEqual({ data: { title: "Home Page" } });
  });

  it("reuses the same client instance on subsequent calls", async () => {
    mockFetch.mockResolvedValue(null);

    const { sanityFetch } = await import("./client");
    await sanityFetch({ query: "*[1]" });
    await sanityFetch({ query: "*[2]" });

    expect(mockCreateClient).toHaveBeenCalledTimes(1);
  });

  it("client.instance returns the SanityClient instance", async () => {
    mockFetch.mockResolvedValue(null);

    const { client } = await import("./client");

    expect(client.instance).not.toBeNull();
    expect(mockCreateClient).toHaveBeenCalledTimes(1);
  });

  it("returns null data and logs warning when projectId is missing", async () => {
    vi.doMock("./env", () => ({
      sanityConfig: {
        projectId: "",
        dataset: "production",
        apiVersion: "2024-01-01",
        token: undefined,
        studioUrl: "/studio",
      },
    }));

    const { sanityFetch } = await import("./client");
    const result = await sanityFetch({ query: "*[_type == 'page']" });

    expect(result).toEqual({ data: null });
    expect(mockLogWarning).toHaveBeenCalledWith(
      "Sanity projectId is not configured — returning null client",
      expect.objectContaining({ action: "sanityGetClient" }),
    );
    expect(mockCreateClient).not.toHaveBeenCalled();
  });
});
