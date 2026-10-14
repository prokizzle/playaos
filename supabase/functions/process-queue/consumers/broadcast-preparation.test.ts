// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DeferredError } from "../deferral";
import { processBroadcastPreparationMessage } from "./broadcast-preparation";

const target = { orgId: "11111111-1111-4111-8111-111111111111", broadcastId: "22222222-2222-4222-8222-222222222222" };
const key = "private-dispatch-key-with-32-characters";
const request = vi.fn();
const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
beforeEach(() => {
  request.mockReset();
  vi.stubGlobal("Deno", { env: { get: (name: string) => name === "SUPABASE_URL" ? "https://db.example.com" : "service-secret" } });
  vi.stubGlobal("fetch", request);
  request.mockResolvedValueOnce(response({ apiBaseUrl: "https://api.example.com", key }));
});
afterEach(() => vi.unstubAllGlobals());

describe("broadcast queue dispatcher", () => {
  it("rejects invalid identities before resolving credentials", async () => {
    await expect(processBroadcastPreparationMessage({ ...target, orgId: "wrong" })).rejects.toThrow("Invalid broadcast");
    expect(request).not.toHaveBeenCalled();
  });
  it("dispatches only the target with authenticated Node job credentials", async () => {
    request.mockResolvedValueOnce(response({ status: "success", stats: { done: true } }));
    await processBroadcastPreparationMessage(target);
    const [url, options] = request.mock.calls[1];
    expect(String(url)).toBe("https://api.example.com/api/internal/jobs/broadcast-preparation");
    expect(options.headers.Authorization).toBe(`Bearer ${key}`);
    expect(JSON.parse(options.body)).toMatchObject({ target });
    expect(options.body).not.toContain(key);
    expect(options.body).not.toContain("service-secret");
    expect(request).toHaveBeenCalledTimes(2);
  });
  it("queues a fresh continuation only after durable progress", async () => {
    request.mockResolvedValueOnce(response({ status: "partial", stats: { done: false, progressed: true } }));
    request.mockResolvedValueOnce(response(42));
    await processBroadcastPreparationMessage(target);
    expect(request.mock.calls[2][0]).toBe("https://db.example.com/rest/v1/rpc/pgmq_send");
    expect(JSON.parse(request.mock.calls[2][1].body)).toEqual({ queue_name: "playaos_broadcast_preparation_queue", message: { type: "broadcast_preparation", ...target, retryCount: 0 } });
  });
  it.each([
    { status: "skipped" },
    { status: "partial", stats: { done: false, progressed: false } },
  ])("defers without resetting progress retries when blocked: %j", async (result) => {
    request.mockResolvedValueOnce(response(result));
    await expect(processBroadcastPreparationMessage(target)).rejects.toBeInstanceOf(DeferredError);
    expect(request).toHaveBeenCalledTimes(2);
  });
  it("fails an unauthorized dispatch without acknowledging or continuing", async () => {
    request.mockResolvedValueOnce(response({}, 401));
    await expect(processBroadcastPreparationMessage(target)).rejects.toThrow("401");
    expect(request).toHaveBeenCalledTimes(2);
  });
  it("rejects malformed job stats", async () => {
    request.mockResolvedValueOnce(response({ status: "success", stats: { done: false } }));
    await expect(processBroadcastPreparationMessage(target)).rejects.toThrow("Invalid broadcast job outcome");
  });
  it("refuses non-local HTTP destinations", async () => {
    request.mockReset().mockResolvedValueOnce(response({ apiBaseUrl: "http://api.example.com", key }));
    await expect(processBroadcastPreparationMessage(target)).rejects.toThrow("requires HTTPS");
    expect(request).toHaveBeenCalledTimes(1);
  });
});
