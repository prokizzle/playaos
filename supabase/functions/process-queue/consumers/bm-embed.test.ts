// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { processBmEmbedMessage } from "./bm-embed";

const ENV: Record<string, string | undefined> = {};
const RUN_ID = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const VECTOR = Array.from({ length: 512 }, () => 0.125);

beforeEach(() => {
  ENV.SUPABASE_URL = "https://sb.example.co";
  ENV.SUPABASE_SERVICE_ROLE_KEY = "service-role-key";
  ENV.AI_GATEWAY_API_KEY = "gateway-key";
  vi.stubGlobal("Deno", { env: { get: (key: string) => ENV[key] } });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

interface FetchCall {
  url: string;
  init?: RequestInit;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function stubFetch(handler: (call: FetchCall) => Response | Promise<Response>) {
  const calls: FetchCall[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const call = { url, init };
      calls.push(call);
      return handler(call);
    }),
  );
  return calls;
}

describe("processBmEmbedMessage", () => {
  it("embeds changed content at 512 dimensions and records success", async () => {
    const calls = stubFetch((call) => {
      if (call.url.endsWith("/bm_embedding_runs") && call.init?.method === "POST") {
        return jsonResponse([{ id: RUN_ID }]);
      }
      if (call.url.endsWith("/rpc/bm_embedding_candidates")) {
        return jsonResponse([
          { uid: "event-1", year: 2026, content: "Sunrise yoga | yoga | Gentle movement", content_hash: "abc" },
        ]);
      }
      if (call.url.includes("ai-gateway.vercel.sh/v1/embeddings")) {
        return jsonResponse({ data: [{ index: 0, embedding: VECTOR }] });
      }
      if (call.url.includes("/bm_embeddings?")) return new Response(null, { status: 201 });
      if (call.url.includes(`/bm_embedding_runs?id=eq.${RUN_ID}`)) return new Response(null, { status: 204 });
      return jsonResponse({ error: `unexpected ${call.url}` }, 500);
    });

    await processBmEmbedMessage({ type: "bm_embed", resource: "event", year: 2026 });

    const gateway = calls.find((call) => call.url.includes("ai-gateway.vercel.sh"));
    expect(gateway?.init?.headers).toMatchObject({ Authorization: "Bearer gateway-key" });
    expect(JSON.parse(String(gateway?.init?.body))).toMatchObject({
      model: "openai/text-embedding-3-small",
      dimensions: 512,
      input: ["Sunrise yoga | yoga | Gentle movement"],
    });

    const upsert = calls.find((call) => call.url.includes("/bm_embeddings?"));
    const rows = JSON.parse(String(upsert?.init?.body)) as Array<Record<string, unknown>>;
    expect(rows[0]).toMatchObject({
      resource: "event",
      uid: "event-1",
      year: 2026,
      content_hash: "abc",
      embedding_model: "openai/text-embedding-3-small",
      embedding: VECTOR,
    });

    const finish = calls.find((call) => call.url.includes(`id=eq.${RUN_ID}`));
    expect(JSON.parse(String(finish?.init?.body))).toMatchObject({ status: "success", rows_embedded: 1 });
  });

  it("does not require gateway credentials when every content hash is current", async () => {
    ENV.AI_GATEWAY_API_KEY = undefined;
    const calls = stubFetch((call) => {
      if (call.url.endsWith("/bm_embedding_runs") && call.init?.method === "POST") {
        return jsonResponse([{ id: RUN_ID }]);
      }
      if (call.url.endsWith("/rpc/bm_embedding_candidates")) return jsonResponse([]);
      if (call.url.includes(`/bm_embedding_runs?id=eq.${RUN_ID}`)) return new Response(null, { status: 204 });
      return jsonResponse({}, 500);
    });

    await expect(processBmEmbedMessage({ type: "bm_embed", resource: "camp", year: 2026 })).resolves.toBeUndefined();
    expect(calls.some((call) => call.url.includes("ai-gateway.vercel.sh"))).toBe(false);
  });

  it("records and throws gateway failures for queue retry and DLQ visibility", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const calls = stubFetch((call) => {
      if (call.url.endsWith("/bm_embedding_runs") && call.init?.method === "POST") {
        return jsonResponse([{ id: RUN_ID }]);
      }
      if (call.url.endsWith("/rpc/bm_embedding_candidates")) {
        return jsonResponse([{ uid: "art-1", year: 2026, content: "Big art", content_hash: "def" }]);
      }
      if (call.url.includes("ai-gateway.vercel.sh")) return new Response("quota exhausted", { status: 429 });
      if (call.url.includes(`/bm_embedding_runs?id=eq.${RUN_ID}`)) return new Response(null, { status: 204 });
      return jsonResponse({}, 500);
    });

    await expect(processBmEmbedMessage({ type: "bm_embed", resource: "art", year: 2026 })).rejects.toThrow(/429/);
    const finish = calls.find((call) => call.url.includes(`id=eq.${RUN_ID}`));
    expect(JSON.parse(String(finish?.init?.body))).toMatchObject({ status: "failed", rows_embedded: null });
    expect(error).toHaveBeenCalledWith(expect.stringContaining('"event":"bm_embedding_failed"'));
  });

  it("records saved rows when continuation enqueue fails and throws for retry", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const candidates = Array.from({ length: 64 }, (_, index) => ({
      uid: `art-${index}`,
      year: 2026,
      content: `Art ${index}`,
      content_hash: `hash-${index}`,
    }));
    const calls = stubFetch((call) => {
      if (call.url.endsWith("/bm_embedding_runs") && call.init?.method === "POST") {
        return jsonResponse([{ id: RUN_ID }]);
      }
      if (call.url.endsWith("/rpc/bm_embedding_candidates")) return jsonResponse(candidates);
      if (call.url.includes("ai-gateway.vercel.sh")) {
        return jsonResponse({ data: candidates.map((_, index) => ({ index, embedding: VECTOR })) });
      }
      if (call.url.includes("/bm_embeddings?")) return new Response(null, { status: 201 });
      if (call.url.endsWith("/rpc/enqueue_bm_embedding_job")) return jsonResponse({ error: "queue down" }, 500);
      if (call.url.includes(`/bm_embedding_runs?id=eq.${RUN_ID}`)) return new Response(null, { status: 204 });
      return jsonResponse({}, 500);
    });

    await expect(processBmEmbedMessage({ type: "bm_embed", resource: "art", year: 2026 })).rejects.toThrow(
      /enqueue next BM embedding batch/,
    );
    const finish = calls.find((call) => call.url.includes(`id=eq.${RUN_ID}`));
    expect(JSON.parse(String(finish?.init?.body))).toMatchObject({ status: "failed", rows_embedded: 64 });
  });
});
