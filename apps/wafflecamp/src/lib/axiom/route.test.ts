import type { Logger } from "@axiomhq/logging";
import { describe, expect, it, vi } from "vitest";

import { REDACTED } from "./redact";
import {
  createAxiomProxyRoute,
  MAX_EVENTS_PER_BATCH,
  MAX_PROXY_BODY_BYTES,
  RATE_LIMIT_MAX,
  RATE_LIMIT_WINDOW_MS,
} from "./route";

function fakeLogger() {
  return { raw: vi.fn(), flush: vi.fn().mockResolvedValue(undefined) } as unknown as Logger & {
    raw: ReturnType<typeof vi.fn>;
    flush: ReturnType<typeof vi.fn>;
  };
}

function post(body: string, ip = "203.0.113.7") {
  return new Request("https://portal.test/api/axiom", {
    method: "POST",
    body,
    headers: { "x-forwarded-for": `${ip}, 10.0.0.1` },
  });
}

/** A body sent chunked, with no content-length header. */
function streamed(chunks: string[]) {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  return new Request("https://portal.test/api/axiom", {
    method: "POST",
    body,
    // @ts-expect-error -- `duplex` is required by undici for stream bodies but missing from the DOM lib type
    duplex: "half",
  });
}

describe("createAxiomProxyRoute", () => {
  it("accepts and drops everything when Axiom is disabled", async () => {
    const logger = fakeLogger();
    const handler = createAxiomProxyRoute({ enabled: false, logger });

    const response = await handler(post(JSON.stringify([{ message: "x" }])));

    expect(response.status).toBe(204);
    expect(logger.raw).not.toHaveBeenCalled();
  });

  it("forwards browser events with secrets redacted and the source forced", async () => {
    const logger = fakeLogger();
    const handler = createAxiomProxyRoute({ enabled: true, logger });

    const response = await handler(
      post(
        JSON.stringify([
          { level: "error", message: "click failed", fields: { token: "t", page: "/x" }, source: "server-log" },
        ]),
      ),
    );

    expect(response.status).toBe(204);
    expect(logger.raw).toHaveBeenCalledWith(
      expect.objectContaining({
        level: "error",
        message: "click failed",
        fields: { token: REDACTED, page: "/x" },
        source: "browser-log",
      }),
    );
    expect(logger.flush).toHaveBeenCalled();
  });

  it("rejects a body that is not a JSON array", async () => {
    const logger = fakeLogger();
    const handler = createAxiomProxyRoute({ enabled: true, logger });

    expect((await handler(post("not json"))).status).toBe(400);
    expect((await handler(post(JSON.stringify({ message: "x" })))).status).toBe(400);
    expect(logger.raw).not.toHaveBeenCalled();
  });

  it("rejects an oversized body", async () => {
    const logger = fakeLogger();
    const handler = createAxiomProxyRoute({ enabled: true, logger });

    const response = await handler(post(`[${"0".repeat(MAX_PROXY_BODY_BYTES)}]`));

    expect(response.status).toBe(413);
    expect(logger.raw).not.toHaveBeenCalled();
  });

  it("skips entries that are not objects", async () => {
    const logger = fakeLogger();
    const handler = createAxiomProxyRoute({ enabled: true, logger });

    await handler(post(JSON.stringify([1, null, "x", { message: "ok" }])));

    expect(logger.raw).toHaveBeenCalledTimes(1);
  });

  it("rejects an oversized chunked body with no content-length", async () => {
    const logger = fakeLogger();
    const handler = createAxiomProxyRoute({ enabled: true, logger });
    const request = streamed(["[", "0,".repeat(MAX_PROXY_BODY_BYTES / 2), "0]"]);

    expect(request.headers.get("content-length")).toBeNull();
    expect((await handler(request)).status).toBe(413);
    expect(logger.raw).not.toHaveBeenCalled();
  });

  it("accepts a small chunked body", async () => {
    const logger = fakeLogger();
    const handler = createAxiomProxyRoute({ enabled: true, logger });

    const response = await handler(streamed(['[{"mess', 'age":"ok"}]']));

    expect(response.status).toBe(204);
    expect(logger.raw).toHaveBeenCalledWith(expect.objectContaining({ message: "ok" }));
  });

  it("keeps only the SDK's event keys and a valid level", async () => {
    const logger = fakeLogger();
    const handler = createAxiomProxyRoute({ enabled: true, logger });

    await handler(
      post(JSON.stringify([{ level: "fatal", message: "m", _time: "t", "@app": { v: 1 }, evil: 1, vercel: "x" }])),
    );

    expect(logger.raw).toHaveBeenCalledWith({
      level: "info",
      message: "m",
      _time: "t",
      "@app": { v: 1 },
      source: "browser-log",
    });
  });

  it("keeps the web-vital source for web vitals", async () => {
    const logger = fakeLogger();
    const handler = createAxiomProxyRoute({ enabled: true, logger });

    await handler(post(JSON.stringify([{ webVital: { name: "LCP" }, _time: 1, path: "/", source: "web-vital" }])));

    expect(logger.raw).toHaveBeenCalledWith({ webVital: { name: "LCP" }, _time: 1, path: "/", source: "web-vital" });
  });

  it("forwards at most MAX_EVENTS_PER_BATCH events", async () => {
    const logger = fakeLogger();
    const handler = createAxiomProxyRoute({ enabled: true, logger });
    const batch = Array.from({ length: MAX_EVENTS_PER_BATCH + 25 }, (_, index) => ({ message: `e${index}` }));

    await handler(post(JSON.stringify(batch)));

    expect(logger.raw).toHaveBeenCalledTimes(MAX_EVENTS_PER_BATCH);
  });

  it("rate-limits each client IP and resets after the window", async () => {
    let time = 0;
    const logger = fakeLogger();
    const handler = createAxiomProxyRoute({ enabled: true, logger, now: () => time });
    const body = JSON.stringify([{ message: "x" }]);

    for (let index = 0; index < RATE_LIMIT_MAX; index += 1) {
      expect((await handler(post(body))).status).toBe(204);
    }
    const limited = await handler(post(body));
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await handler(post(body, "198.51.100.9"))).status).toBe(204);

    time += RATE_LIMIT_WINDOW_MS;
    expect((await handler(post(body))).status).toBe(204);
  });

  it("still answers when flushing fails", async () => {
    const logger = fakeLogger();
    logger.flush.mockRejectedValue(new Error("axiom down"));
    const handler = createAxiomProxyRoute({ enabled: true, logger });

    const response = await handler(post(JSON.stringify([{ message: "x" }])));

    expect(response.status).toBe(204);
  });
});
