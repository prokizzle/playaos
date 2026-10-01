import { describe, expect, it, vi } from "vitest";

import { SUPABASE_REQUEST_TIMEOUT_MS, withFetchTimeout, withTimeout } from "./supabase-timeout";

/** A fetch that never resolves on its own — it only settles when its signal aborts. */
function hangingFetch(): typeof globalThis.fetch {
  return vi.fn(
    (_input: Parameters<typeof globalThis.fetch>[0], init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
      }),
  );
}

describe("withFetchTimeout", () => {
  it("defaults to a timeout well under the 60s function limit", () => {
    expect(SUPABASE_REQUEST_TIMEOUT_MS).toBeLessThanOrEqual(15_000);
  });

  it("passes the response through when the request finishes in time", async () => {
    const response = new Response("ok");
    const baseFetch = vi.fn().mockResolvedValue(response);

    await expect(withFetchTimeout(baseFetch, 1_000)("https://example.test/rest/v1/profiles")).resolves.toBe(response);
    expect(baseFetch).toHaveBeenCalledWith(
      "https://example.test/rest/v1/profiles",
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it("preserves the caller's other init options", async () => {
    const baseFetch = vi.fn().mockResolvedValue(new Response("ok"));

    await withFetchTimeout(baseFetch, 1_000)("https://example.test", { method: "POST", body: "{}" });

    expect(baseFetch).toHaveBeenCalledWith(
      "https://example.test",
      expect.objectContaining({ method: "POST", body: "{}" }),
    );
  });

  it("rejects when the request hangs", async () => {
    await expect(withFetchTimeout(hangingFetch(), 20)("https://example.test")).rejects.toBeDefined();
  });

  it("still honours an abort signal supplied by the caller", async () => {
    const controller = new AbortController();
    const pending = withFetchTimeout(hangingFetch(), 60_000)("https://example.test", {
      signal: controller.signal,
    });

    controller.abort(new Error("caller cancelled"));

    await expect(pending).rejects.toThrow("caller cancelled");
  });

  it("still honours the abort signal of a Request input", async () => {
    const controller = new AbortController();
    const request = new Request("https://example.test", { signal: controller.signal });
    const pending = withFetchTimeout(hangingFetch(), 60_000)(request);

    controller.abort(new Error("request cancelled"));

    await expect(pending).rejects.toThrow("request cancelled");
  });
});

describe("withTimeout", () => {
  it("resolves with the promise's value when it settles in time", async () => {
    await expect(withTimeout(Promise.resolve("ok"), 1_000)).resolves.toBe("ok");
  });

  it("rejects with the promise's error when it settles in time", async () => {
    await expect(withTimeout(Promise.reject(new Error("boom")), 1_000)).rejects.toThrow("boom");
  });

  it("rejects after the timeout when the promise never settles", async () => {
    const never = new Promise<never>(() => {
      // Intentionally never settles — the timeout must win.
    });
    await expect(withTimeout(never, 20)).rejects.toThrow(/Timed out after 20ms/);
  });

  it("does not surface a late rejection from the abandoned promise", async () => {
    // The underlying promise rejecting after the timeout must not become an
    // unhandled rejection — the .then handler absorbs it.
    const late = new Promise<never>((_, reject) => setTimeout(() => reject(new Error("late")), 40));
    await expect(withTimeout(late, 10)).rejects.toThrow(/Timed out after 10ms/);
    await new Promise((r) => setTimeout(r, 60));
  });
});
