import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fetchDustjunkieEntity, fetchDustjunkieReservations, postDustjunkieFunction } from "./client";
import {
  DustjunkieError,
  DustjunkieHttpError,
  DustjunkieNetworkError,
  DustjunkieResponseError,
  DustjunkieTimeoutError,
} from "./errors";

const OPTIONS = { appId: "app1", campId: "camp1" };

/** A fetch that never settles on its own and rejects like undici when its signal aborts. */
const hangingFetch = (_url: RequestInfo | URL, init?: RequestInit): Promise<Response> =>
  new Promise<Response>((_resolve, reject) => {
    init?.signal?.addEventListener("abort", () => reject(new DOMException("The operation was aborted.", "AbortError")));
  });

beforeEach(() => {
  vi.restoreAllMocks();
  // Guard: a test that forgets to mock fetch must never reach dustjunkie.app.
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("unmocked fetch in a DustJunkie client test"));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("fetchDustjunkieReservations", () => {
  it("calls the camp-scoped entities URL and parses the renter array", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        new Response(
          JSON.stringify([
            { id: "r1", email: "a@b.com", first_name: "A", payment_amount: 100, extra_field: "ignored" },
          ]),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      );

    const result = await fetchDustjunkieReservations({ appId: "app1", campId: "camp1" });

    const calledUrl = fetchMock.mock.calls[0][0] as string;
    expect(calledUrl).toContain("/apps/app1/entities/Renter?q=");
    expect(calledUrl).toContain(encodeURIComponent(JSON.stringify({ camp_id: "camp1" })));
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ id: "r1", email: "a@b.com" });
  });

  it("throws on a non-2xx response", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("nope", { status: 500 }));
    await expect(fetchDustjunkieReservations(OPTIONS)).rejects.toThrow(/500/);
  });

  it("throws when the payload is not an array of renters", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ message: "not an array" }), { status: 200 }),
    );
    await expect(fetchDustjunkieReservations(OPTIONS)).rejects.toThrow();
  });

  it("maps a schema mismatch to DustjunkieResponseError, not a raw ZodError", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify([{ id: 42 }]), { status: 200 }));
    const err = await fetchDustjunkieReservations(OPTIONS).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(DustjunkieResponseError);
    expect(err).toBeInstanceOf(DustjunkieError);
    expect((err as Error).message).toBe("DustJunkie returned an unexpected Renter response");
  });
});

describe("fetchDustjunkieEntity", () => {
  it("encodes the appId into the URL path", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("[]", { status: 200 }));
    await fetchDustjunkieEntity("Bike", {}, { appId: "a/b" });
    expect(fetchMock.mock.calls[0][0]).toBe("https://dustjunkie.app/api/apps/a%2Fb/entities/Bike");
  });

  it("maps a non-2xx response to DustjunkieHttpError carrying the status", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("nope", { status: 503 }));
    const err = await fetchDustjunkieEntity("Bike", {}, OPTIONS).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(DustjunkieHttpError);
    expect((err as DustjunkieHttpError).status).toBe(503);
    expect((err as Error).message).toBe("DustJunkie API returned 503");
  });

  it("maps a non-JSON body to DustjunkieResponseError", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("<html>oops</html>", { status: 200 }));
    const err = await fetchDustjunkieEntity("Bike", {}, OPTIONS).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(DustjunkieResponseError);
    expect((err as Error).message).toBe("DustJunkie API returned a non-JSON response");
  });

  it("maps a network failure (fetch TypeError) to DustjunkieNetworkError", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("fetch failed"));
    const err = await fetchDustjunkieEntity("Bike", {}, OPTIONS).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(DustjunkieNetworkError);
    expect(err).toBeInstanceOf(DustjunkieError);
  });

  it("maps a timeout to DustjunkieTimeoutError after 10s", async () => {
    vi.useFakeTimers();
    vi.spyOn(globalThis, "fetch").mockImplementation(hangingFetch);
    const pending = fetchDustjunkieEntity("Bike", {}, OPTIONS).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(10_000);
    const err = await pending;
    expect(err).toBeInstanceOf(DustjunkieTimeoutError);
    expect(err).toBeInstanceOf(DustjunkieError);
  });
});

describe("postDustjunkieFunction", () => {
  it("keeps the function name in HTTP error messages", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("forbidden", { status: 403 }));
    await expect(postDustjunkieFunction("submit-reservation-request", {}, OPTIONS)).rejects.toThrow(
      "DustJunkie function submit-reservation-request returned 403",
    );
  });

  it("maps a network failure (fetch TypeError) to DustjunkieNetworkError", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("fetch failed"));
    const err = await postDustjunkieFunction("submit-reservation-request", {}, OPTIONS).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(DustjunkieNetworkError);
  });

  it("maps a timeout to DustjunkieTimeoutError after 12s, not 10s", async () => {
    vi.useFakeTimers();
    vi.spyOn(globalThis, "fetch").mockImplementation(hangingFetch);
    let settled: unknown;
    const pending = postDustjunkieFunction("submit-reservation-request", {}, OPTIONS).catch((e: unknown) => {
      settled = e;
      return e;
    });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(settled).toBeUndefined();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(await pending).toBeInstanceOf(DustjunkieTimeoutError);
  });
});
