import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockCreateClient, mockDefineLive, mockLiveFetch, mockLogError, mockLogWarning, MockSanityLive } = vi.hoisted(
  () => ({
    mockCreateClient: vi.fn(),
    mockDefineLive: vi.fn(),
    mockLiveFetch: vi.fn(),
    mockLogError: vi.fn(),
    mockLogWarning: vi.fn(),
    MockSanityLive: vi.fn(() => null),
  }),
);

vi.mock("next-sanity", () => ({
  createClient: mockCreateClient,
}));

vi.mock("next-sanity/live", () => ({
  defineLive: mockDefineLive,
}));

vi.mock("@/lib/errors/logger", () => ({
  logError: mockLogError,
  logWarning: mockLogWarning,
}));

describe("Sanity live fetch", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    mockCreateClient.mockReturnValue({ fetch: vi.fn() });
    mockDefineLive.mockReturnValue({
      sanityFetch: mockLiveFetch,
      SanityLive: MockSanityLive,
    });
    vi.doMock("./env", () => ({
      sanityConfig: {
        projectId: "project-id",
        dataset: "production",
        apiVersion: "2024-01-01",
        token: "read-token",
        studioUrl: "/admin/studio",
      },
    }));
  });

  it("returns null data and logs a warning for unauthorized Sanity Live responses", async () => {
    const unauthorizedError = Object.assign(new Error("Unauthorized - Session not found"), { statusCode: 401 });
    mockLiveFetch.mockRejectedValue(unauthorizedError);

    const { sanityFetch } = await import("./live");

    const result = await sanityFetch({ query: "*[_type == 'siteSettings'][0]" });

    expect(result).toEqual({ data: null });
    expect(mockLogWarning).toHaveBeenCalledWith(
      "Sanity Live request unauthorized; returning null marketing data",
      expect.objectContaining({ action: "sanityLiveFetch" }),
    );
    expect(mockLogError).not.toHaveBeenCalled();
  });

  it("detects unauthorized Sanity Live responses from status fields", async () => {
    const unauthorizedError = Object.assign(new Error("Request failed"), { status: 401 });
    mockLiveFetch.mockRejectedValue(unauthorizedError);

    const { sanityFetch } = await import("./live");

    const result = await sanityFetch({ query: "*[_type == 'siteSettings'][0]" });

    expect(result).toEqual({ data: null });
    expect(mockLogWarning).toHaveBeenCalledWith(
      "Sanity Live request unauthorized; returning null marketing data",
      expect.objectContaining({ action: "sanityLiveFetch" }),
    );
    expect(mockLogError).not.toHaveBeenCalled();
  });

  it("detects unauthorized Sanity Live responses from error messages", async () => {
    mockLiveFetch.mockRejectedValue(new Error("Session not found"));

    const { sanityFetch } = await import("./live");

    const result = await sanityFetch({ query: "*[_type == 'siteSettings'][0]" });

    expect(result).toEqual({ data: null });
    expect(mockLogWarning).toHaveBeenCalledWith(
      "Sanity Live request unauthorized; returning null marketing data",
      expect.objectContaining({ action: "sanityLiveFetch" }),
    );
    expect(mockLogError).not.toHaveBeenCalled();
  });

  it("returns null data and warns (not errors) on transient CDN failures", async () => {
    // Production shape (WAFFLES-ADMIN-9X): `TypeError: fetch failed` with an undici
    // ConnectTimeoutError on the cause chain, raised while rendering `GET /`.
    const cause = Object.assign(
      new Error("Connect Timeout Error (attempted address: 191uu26y.apicdn.sanity.io:443, timeout: 10000ms)"),
      { name: "ConnectTimeoutError", code: "UND_ERR_CONNECT_TIMEOUT" },
    );
    mockLiveFetch.mockRejectedValue(Object.assign(new TypeError("fetch failed"), { cause }));

    const { sanityFetch } = await import("./live");

    const result = await sanityFetch({ query: "*[_type == 'marketingPage'][0]" });

    expect(result).toEqual({ data: null });
    expect(mockLogWarning).toHaveBeenCalledWith(
      "Sanity Live request failed transiently; returning null marketing data",
      expect.objectContaining({ action: "sanityLiveFetch" }),
    );
    expect(mockLogError).not.toHaveBeenCalled();
  });

  it("degrades (instead of throwing) for socket resets and 5xx responses", async () => {
    const { sanityFetch } = await import("./live");

    mockLiveFetch.mockRejectedValueOnce(Object.assign(new Error("socket hang up"), { code: "ECONNRESET" }));
    expect(await sanityFetch({ query: "*[_type == 'siteSettings'][0]" })).toEqual({ data: null });

    mockLiveFetch.mockRejectedValueOnce(Object.assign(new Error("502 Bad Gateway"), { statusCode: 502 }));
    expect(await sanityFetch({ query: "*[_type == 'siteSettings'][0]" })).toEqual({ data: null });

    expect(mockLogError).not.toHaveBeenCalled();
  });

  it("logs and rethrows non-unauthorized Sanity Live failures", async () => {
    const unexpectedError = new Error("Sanity query failed");
    mockLiveFetch.mockRejectedValue(unexpectedError);

    const { sanityFetch } = await import("./live");

    await expect(sanityFetch({ query: "*[_type == 'siteSettings'][0]" })).rejects.toThrow("Sanity query failed");
    expect(mockLogError).toHaveBeenCalledWith(unexpectedError, expect.objectContaining({ action: "sanityLiveFetch" }));
    expect(mockLogWarning).not.toHaveBeenCalled();
  });
});
