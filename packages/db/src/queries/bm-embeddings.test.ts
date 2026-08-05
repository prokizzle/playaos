import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BM_EMBEDDING_DIMENSIONS, BM_EMBEDDING_MODEL, embedBmSearchQuery } from "./bm-embeddings";

describe("embedBmSearchQuery", () => {
  beforeEach(() => {
    vi.stubEnv("AI_GATEWAY_API_KEY", "gateway-key");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("requests a 512-dimensional gateway embedding", async () => {
    const embedding = Array.from({ length: BM_EMBEDDING_DIMENSIONS }, () => 0.25);
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ data: [{ index: 0, embedding }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(embedBmSearchQuery("quiet sunrise meditation")).resolves.toEqual(embedding);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://ai-gateway.vercel.sh/v1/embeddings",
      expect.objectContaining({
        method: "POST",
        signal: expect.any(AbortSignal),
        body: JSON.stringify({
          model: BM_EMBEDDING_MODEL,
          input: "quiet sunrise meditation",
          dimensions: BM_EMBEDDING_DIMENSIONS,
          encoding_format: "float",
        }),
      }),
    );
  });

  it("returns null and emits an instrumented warning when the gateway fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("gateway unavailable")));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {
      // Expected degradation signal under test.
    });

    await expect(embedBmSearchQuery("dance party")).resolves.toBeNull();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('"event":"bm_query_embedding_failed"'));
  });

  it("rejects a vector with the wrong dimensions without taking search down", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ data: [{ index: 0, embedding: [0.1, 0.2] }] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );
    vi.spyOn(console, "warn").mockImplementation(() => {
      // Expected degradation signal under test.
    });

    await expect(embedBmSearchQuery("art car")).resolves.toBeNull();
  });
});
