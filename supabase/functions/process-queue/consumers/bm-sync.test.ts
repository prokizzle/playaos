// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { processBmSyncMessage } from "./bm-sync";
import { DeferredError } from "../deferral";

const ENV: Record<string, string | undefined> = {};
const RUN_ID = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

beforeEach(() => {
  ENV.SUPABASE_URL = "https://sb.example.co";
  ENV.SUPABASE_SERVICE_ROLE_KEY = "service-role-key";
  ENV.BURNING_MAN_API_KEY = "bm-key";
  vi.stubGlobal("Deno", { env: { get: (k: string) => ENV[k] } });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

interface FetchCall {
  url: string;
  init?: RequestInit;
}

function stubFetch(handler: (call: FetchCall) => Response | Promise<Response>) {
  const calls: FetchCall[] = [];
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const call = { url, init };
    calls.push(call);
    return handler(call);
  });
  vi.stubGlobal("fetch", fetchMock);
  return { fetchMock, calls };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("processBmSyncMessage", () => {
  it("writes a running sync row, upserts camps, then marks success", async () => {
    const { calls } = stubFetch((call) => {
      if (call.url.includes("/bm_sync_runs") && call.init?.method === "POST") {
        return jsonResponse([{ id: RUN_ID }]);
      }
      if (call.url.includes("api.burningman.org/api/camp")) {
        return jsonResponse([{ uid: "c1", name: "Census", year: 2026, accepting_campers: true }]);
      }
      if (call.url.includes("/bm_camps") && call.init?.method === "POST") {
        return new Response(null, { status: 201 });
      }
      if (call.url.includes(`/bm_sync_runs?id=eq.${RUN_ID}`) && call.init?.method === "PATCH") {
        return new Response(null, { status: 204 });
      }
      if (call.url.includes("/rpc/enqueue_bm_embedding_job")) {
        return new Response(null, { status: 204 });
      }
      return jsonResponse({ error: `unexpected ${call.url}` }, 500);
    });

    await processBmSyncMessage({ type: "bm_sync", resource: "camp", year: 2026, retryCount: 0 });

    const insert = calls.find((c) => c.url.includes("/bm_sync_runs") && c.init?.method === "POST");
    expect(JSON.parse(String(insert?.init?.body))).toMatchObject({
      resource: "camp",
      year: 2026,
      status: "running",
    });

    const bm = calls.find((c) => c.url.includes("api.burningman.org/api/camp"));
    expect(bm?.init?.headers).toMatchObject({ "X-API-Key": "bm-key" });

    const upsert = calls.find((c) => c.url.includes("/bm_camps"));
    expect(upsert?.url).toContain("on_conflict=uid,year");
    expect(JSON.parse(String(upsert?.init?.body))).toEqual([
      expect.objectContaining({ uid: "c1", name: "Census", accepting_campers: true }),
    ]);

    const finish = calls.find((c) => c.url.includes(`id=eq.${RUN_ID}`) && c.init?.method === "PATCH");
    expect(JSON.parse(String(finish?.init?.body))).toMatchObject({
      status: "success",
      rows_upserted: 1,
      http_status: 200,
    });
  });

  it("dedupes rows sharing a uid before upserting (last occurrence wins)", async () => {
    // Seen in production 2026-08-03: the BM API returned the same uid twice in
    // one /event response. PostgREST posts a chunk as a single INSERT, so the
    // duplicate failed the whole sync with 21000 "ON CONFLICT DO UPDATE
    // command cannot affect row a second time".
    const { calls } = stubFetch((call) => {
      if (call.url.includes("/bm_sync_runs") && call.init?.method === "POST") {
        return jsonResponse([{ id: RUN_ID }]);
      }
      if (call.url.includes("api.burningman.org/api/camp")) {
        return jsonResponse([
          { uid: "c1", name: "First Occurrence", year: 2026 },
          { uid: "c2", name: "Other Camp", year: 2026 },
          { uid: "c1", name: "Last Occurrence", year: 2026 },
        ]);
      }
      if (call.url.includes("/bm_camps") && call.init?.method === "POST") {
        return new Response(null, { status: 201 });
      }
      if (call.url.includes(`/bm_sync_runs?id=eq.${RUN_ID}`) && call.init?.method === "PATCH") {
        return new Response(null, { status: 204 });
      }
      if (call.url.includes("/rpc/enqueue_bm_embedding_job")) {
        return new Response(null, { status: 204 });
      }
      return jsonResponse({ error: `unexpected ${call.url}` }, 500);
    });

    await processBmSyncMessage({ type: "bm_sync", resource: "camp", year: 2026, retryCount: 0 });

    const upsert = calls.find((c) => c.url.includes("/bm_camps"));
    const body = JSON.parse(String(upsert?.init?.body)) as Array<{ uid: string; name: string }>;
    expect(body).toHaveLength(2);
    expect(body.filter((r) => r.uid === "c1")).toEqual([expect.objectContaining({ name: "Last Occurrence" })]);

    // rows_upserted reports what was actually sent, not the pre-dedupe count.
    const finish = calls.find((c) => c.url.includes(`id=eq.${RUN_ID}`) && c.init?.method === "PATCH");
    expect(JSON.parse(String(finish?.init?.body))).toMatchObject({ status: "success", rows_upserted: 2 });
  });

  it("records a failed sync run and throws when the API key is missing", async () => {
    ENV.BURNING_MAN_API_KEY = undefined;
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { calls } = stubFetch((call) => {
      if (call.url.includes("/bm_sync_runs") && call.init?.method === "POST") {
        return jsonResponse([{ id: RUN_ID }]);
      }
      if (call.init?.method === "PATCH") {
        return new Response(null, { status: 204 });
      }
      return jsonResponse({}, 500);
    });

    await expect(
      processBmSyncMessage({ type: "bm_sync", resource: "art", year: 2026, retryCount: 0 }),
    ).rejects.toThrow(/BURNING_MAN_API_KEY/);

    const finish = calls.find((c) => c.init?.method === "PATCH");
    expect(JSON.parse(String(finish?.init?.body))).toMatchObject({
      status: "failed",
      error: "BURNING_MAN_API_KEY is not set",
    });
    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining('"area":"bm-ingest"'),
    );
    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining('"state":"never_configured"'),
    );
  });

  it("defers event sync until camp and art have succeeded", async () => {
    const { fetchMock } = stubFetch((call) => {
      if (call.url.includes("/bm_sync_runs?") && !call.init?.method) {
        return jsonResponse([]); // no successful prior runs
      }
      return jsonResponse({}, 500);
    });

    await expect(
      processBmSyncMessage({ type: "bm_sync", resource: "event", year: 2026, retryCount: 0 }),
    ).rejects.toThrow(/Deferring event sync/);
    expect(fetchMock).toHaveBeenCalled();
  });

  it("signals the deferral as DeferredError so it is re-enqueued, not retried", async () => {
    // process-queue branches on the error *type*: a plain Error spends one of the
    // 3 retries and dead-letters the job after ~18 minutes, which a slow camp+art
    // sync can exceed. Asserting the message text alone would not catch that.
    stubFetch((call) => {
      if (call.url.includes("/bm_sync_runs?") && !call.init?.method) {
        return jsonResponse([]);
      }
      return jsonResponse({}, 500);
    });

    await expect(
      processBmSyncMessage({ type: "bm_sync", resource: "event", year: 2026 }),
    ).rejects.toBeInstanceOf(DeferredError);
  });

  it("does not defer once camp and art have both succeeded", async () => {
    stubFetch((call) => {
      if (call.url.includes("/bm_sync_runs?") && !call.init?.method) {
        return jsonResponse([{ id: RUN_ID }]); // camp and art both have a success
      }
      if (call.url.includes("/bm_sync_runs") && call.init?.method === "POST") {
        return jsonResponse([{ id: RUN_ID }]);
      }
      if (call.url.includes("api.burningman.org")) {
        return jsonResponse([]);
      }
      if (call.url.includes("/rpc/rebuild_bm_occurrences")) {
        return jsonResponse(0);
      }
      return jsonResponse({});
    });

    await expect(
      processBmSyncMessage({ type: "bm_sync", resource: "event", year: 2026 }),
    ).resolves.toBeUndefined();
  });

  it("rebuilds bm_occurrences via RPC after a successful event upsert", async () => {
    const { calls } = stubFetch((call) => {
      if (call.url.includes("/bm_sync_runs?") && !call.init?.method) {
        return jsonResponse([{ id: RUN_ID }]);
      }
      if (call.url.includes("/bm_sync_runs") && call.init?.method === "POST") {
        return jsonResponse([{ id: RUN_ID }]);
      }
      if (call.url.includes("api.burningman.org/api/event")) {
        return jsonResponse([
          {
            uid: "e1",
            year: 2026,
            title: "Sunrise Yoga",
            occurrence_set: [{ start_time: "2026-08-25T06:00:00-07:00", end_time: "2026-08-25T07:00:00-07:00" }],
          },
          {
            uid: "e2",
            year: 2026,
            title: "No times yet",
            // omit occurrence_set — must not share a PostgREST chunk with e1
          },
        ]);
      }
      if (call.url.includes("/bm_events") && call.init?.method === "POST") {
        return new Response(null, { status: 201 });
      }
      if (call.url.includes("/rpc/rebuild_bm_occurrences")) {
        return jsonResponse(1);
      }
      if (call.init?.method === "PATCH") {
        return new Response(null, { status: 204 });
      }
      if (call.url.includes("/rpc/enqueue_bm_embedding_job")) {
        return jsonResponse(null);
      }
      return jsonResponse({});
    });

    await processBmSyncMessage({ type: "bm_sync", resource: "event", year: 2026, retryCount: 0 });

    const eventUpserts = calls.filter((c) => c.url.includes("/bm_events") && c.init?.method === "POST");
    expect(eventUpserts).toHaveLength(2);
    const bodies = eventUpserts.map((c) => JSON.parse(String(c.init?.body)) as Array<Record<string, unknown>>);
    const withSet = bodies.find((b) => b.some((r) => Object.prototype.hasOwnProperty.call(r, "occurrence_set")));
    const withoutSet = bodies.find((b) => b.every((r) => !Object.prototype.hasOwnProperty.call(r, "occurrence_set")));
    expect(withSet).toEqual([expect.objectContaining({ uid: "e1" })]);
    expect(withoutSet).toEqual([expect.objectContaining({ uid: "e2" })]);

    const rebuild = calls.find((c) => c.url.includes("/rpc/rebuild_bm_occurrences"));
    expect(rebuild).toBeDefined();
    const body = JSON.parse(String(rebuild?.init?.body));
    expect(body.p_year).toBe(2026);
    expect(body.p_rows).toBeUndefined();
  });

  it("records http_status on a BM API failure", async () => {
    const { calls } = stubFetch((call) => {
      if (call.url.includes("/bm_sync_runs") && call.init?.method === "POST") {
        return jsonResponse([{ id: RUN_ID }]);
      }
      if (call.url.includes("api.burningman.org")) {
        return new Response("nope", { status: 401 });
      }
      if (call.init?.method === "PATCH") {
        return new Response(null, { status: 204 });
      }
      return jsonResponse({}, 500);
    });

    await expect(
      processBmSyncMessage({ type: "bm_sync", resource: "camp", year: 2026, retryCount: 0 }),
    ).rejects.toThrow(/401/);

    const finish = calls.find((c) => c.init?.method === "PATCH");
    expect(JSON.parse(String(finish?.init?.body))).toMatchObject({
      status: "failed",
      http_status: 401,
    });
  });

  it("does not fail a successful mirror sync when embedding enqueue fails", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    stubFetch((call) => {
      if (call.url.includes("/bm_sync_runs") && call.init?.method === "POST") {
        return jsonResponse([{ id: RUN_ID }]);
      }
      if (call.url.includes("api.burningman.org/api/camp")) {
        return jsonResponse([{ uid: "c1", name: "Census", year: 2026 }]);
      }
      if (call.url.includes("/bm_camps") && call.init?.method === "POST") {
        return new Response(null, { status: 201 });
      }
      if (call.url.includes(`/bm_sync_runs?id=eq.${RUN_ID}`) && call.init?.method === "PATCH") {
        return new Response(null, { status: 204 });
      }
      if (call.url.includes("/rpc/enqueue_bm_embedding_job")) {
        return new Response("queue unavailable", { status: 503 });
      }
      return jsonResponse({ error: `unexpected ${call.url}` }, 500);
    });

    await expect(
      processBmSyncMessage({ type: "bm_sync", resource: "camp", year: 2026, retryCount: 0 }),
    ).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('"event":"bm_embedding_enqueue_failed"'));
  });
});
