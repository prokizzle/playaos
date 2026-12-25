import type { Transport } from "@axiomhq/logging";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { REDACTED } from "./redact";

const axiomCtor = vi.hoisted(() => vi.fn());

vi.mock("@axiomhq/js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@axiomhq/js")>();
  class FakeAxiomWithoutBatching extends actual.AxiomWithoutBatching {
    constructor(options: ConstructorParameters<typeof actual.AxiomWithoutBatching>[0]) {
      axiomCtor(options);
      super(options);
    }
  }
  return { ...actual, AxiomWithoutBatching: FakeAxiomWithoutBatching };
});

import {
  createAxiomLogger,
  emitAxiomLog,
  platformWaitUntil,
  REQUEST_CONTEXT_SYMBOLS,
  scheduleAxiomFlush,
  vercelContext,
} from "./logger";

const ENABLED = { enabled: true, token: "xaat-test", dataset: "playa-os", logLevel: "info" } as const;

function recordingTransport() {
  const events: Array<Record<string, unknown>> = [];
  const transport: Transport = {
    log: (logs) => {
      events.push(...logs);
    },
    flush: () => undefined,
  };
  return { events, transport };
}

describe("createAxiomLogger", () => {
  let warnSpy: ReturnType<typeof vi.spyOn>;
  let errorSpy: ReturnType<typeof vi.spyOn>;
  let fetchSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    axiomCtor.mockReset();
    warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}"));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("with no token (local dev, tests, preview)", () => {
    it("builds no Axiom client and reports itself disabled", () => {
      const { enabled } = createAxiomLogger({ runtime: "server", server: { enabled: false, logLevel: "info" } });

      expect(enabled).toBe(false);
      expect(axiomCtor).not.toHaveBeenCalled();
    });

    it("logs and flushes silently: no throw, no console output, no network", async () => {
      const { logger } = createAxiomLogger({ runtime: "server", server: { enabled: false, logLevel: "info" } });

      expect(() => {
        logger.error("boom", { action: "x" });
        logger.warn("careful");
        logger.info("hello");
        logger.debug("details");
      }).not.toThrow();
      await expect(logger.flush()).resolves.toBeUndefined();

      expect(warnSpy).not.toHaveBeenCalled();
      expect(errorSpy).not.toHaveBeenCalled();
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it("stays disabled in the browser unless NEXT_PUBLIC_AXIOM_ENABLED is set", async () => {
      const { enabled, logger } = createAxiomLogger({
        runtime: "browser",
        browser: { enabled: false, logLevel: "info" },
      });

      logger.error("boom");
      await logger.flush();

      expect(enabled).toBe(false);
      expect(fetchSpy).not.toHaveBeenCalled();
    });
  });

  describe("with a token and dataset", () => {
    it("builds one Axiom client with the server token", () => {
      const { enabled } = createAxiomLogger({
        runtime: "server",
        server: { enabled: true, token: "xaat-test", dataset: "playa-os", logLevel: "info" },
      });

      expect(enabled).toBe(true);
      expect(axiomCtor).toHaveBeenCalledTimes(1);
      expect(axiomCtor).toHaveBeenCalledWith(expect.objectContaining({ token: "xaat-test" }));
    });

    it("routes ingest to the edge domain when one is configured", () => {
      createAxiomLogger({
        runtime: "server",
        server: {
          enabled: true,
          token: "xaat-test",
          dataset: "playa-os",
          edge: "us-east-1.aws.edge.axiom.co",
          logLevel: "info",
        },
      });

      expect(axiomCtor).toHaveBeenCalledWith(expect.objectContaining({ edge: "us-east-1.aws.edge.axiom.co" }));
    });

    it("leaves the default endpoint alone without an edge domain", () => {
      createAxiomLogger({
        runtime: "server",
        server: { enabled: true, token: "xaat-test", dataset: "playa-os", logLevel: "info" },
      });

      expect(axiomCtor.mock.calls[0]?.[0]).not.toHaveProperty("edge");
    });

    it("maps message, level and fields onto the event and redacts secrets", () => {
      const { events, transport } = recordingTransport();
      const { logger } = createAxiomLogger({
        runtime: "server",
        server: { enabled: true, token: "xaat-test", dataset: "playa-os", logLevel: "info" },
        transport,
      });

      logger.warn("Payment retry", { action: "pay", userId: "u-1", apiKey: "sk_live_x" });

      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        level: "warn",
        message: "Payment retry",
        fields: { action: "pay", userId: "u-1", apiKey: REDACTED },
      });
    });

    it("drops events below the configured level", () => {
      const { events, transport } = recordingTransport();
      const { logger } = createAxiomLogger({
        runtime: "server",
        server: { enabled: true, token: "xaat-test", dataset: "playa-os", logLevel: "warn" },
        transport,
      });

      logger.info("ignored");
      logger.debug("ignored");
      logger.error("kept");

      expect(events.map((event) => event.message)).toEqual(["kept"]);
    });
  });
});

describe("emitAxiomLog", () => {
  it("breaks circular fields instead of dropping the event", () => {
    const { events, transport } = recordingTransport();
    const { logger } = createAxiomLogger({ runtime: "server", server: ENABLED, transport, vercel: null });
    const circular: Record<string, unknown> = { name: "loop" };
    circular.self = circular;

    expect(() => emitAxiomLog("error", "circular", circular, logger)).not.toThrow();

    expect(events).toHaveLength(1);
    expect(events[0]?.fields).toMatchObject({ name: "loop", self: "[Circular]" });
  });

  it("redacts tokens inside the message", () => {
    const { events, transport } = recordingTransport();
    const { logger } = createAxiomLogger({ runtime: "server", server: ENABLED, transport, vercel: null });

    emitAxiomLog("warn", "upstream rejected Bearer abc.def", {}, logger);

    expect(events[0]?.message).toBe(`upstream rejected Bearer ${REDACTED}`);
  });

  it("never throws when a transport throws", () => {
    const transport: Transport = {
      log: () => {
        throw new Error("transport down");
      },
      flush: () => undefined,
    };
    const { logger } = createAxiomLogger({
      runtime: "server",
      server: { enabled: true, token: "xaat-test", dataset: "playa-os", logLevel: "info" },
      transport,
    });

    expect(() => emitAxiomLog("info", "hello", {}, logger)).not.toThrow();
  });
});

describe("server deployment context", () => {
  it("reads Vercel env, region and deployment id, and nothing off Vercel", () => {
    expect(vercelContext({ VERCEL_ENV: "production", VERCEL_REGION: "iad1", VERCEL_DEPLOYMENT_ID: "dpl_1" })).toEqual({
      environment: "production",
      region: "iad1",
      deploymentId: "dpl_1",
    });
    expect(vercelContext({})).toBeNull();
  });

  it("stamps the context on server events only", () => {
    const vercel = { environment: "preview", region: "sfo1" };
    const server = recordingTransport();
    createAxiomLogger({ runtime: "server", server: ENABLED, transport: server.transport, vercel }).logger.info("s");
    const browser = recordingTransport();
    createAxiomLogger({
      runtime: "browser",
      browser: { enabled: true, logLevel: "info" },
      transport: browser.transport,
      vercel,
    }).logger.info("b");

    expect(server.events[0]?.vercel).toEqual(vercel);
    expect(browser.events[0]).not.toHaveProperty("vercel");
  });
});

describe("scheduleAxiomFlush", () => {
  const scope = globalThis as unknown as Record<symbol, unknown>;

  afterEach(() => {
    for (const symbol of REQUEST_CONTEXT_SYMBOLS) delete scope[symbol];
  });

  function flushingHandle() {
    let resolveFlush: () => void = () => undefined;
    const flushed = new Promise<void>((resolve) => {
      resolveFlush = resolve;
    });
    const transport: Transport = { log: () => undefined, flush: () => flushed };
    const handle = createAxiomLogger({ runtime: "server", server: ENABLED, transport, vercel: null });
    return { handle, resolveFlush };
  }

  it("hands the flush promise to Vercel's request-context waitUntil", async () => {
    const waitUntil = vi.fn();
    scope[REQUEST_CONTEXT_SYMBOLS[0] as symbol] = { get: () => ({ waitUntil }) };
    const { handle, resolveFlush } = flushingHandle();

    scheduleAxiomFlush(handle);

    expect(waitUntil).toHaveBeenCalledTimes(1);
    const promise = waitUntil.mock.calls[0]?.[0] as Promise<unknown>;
    expect(promise).toBeInstanceOf(Promise);
    resolveFlush();
    await expect(promise).resolves.toBeUndefined();
  });

  it("falls back to Next's own request context (next start)", () => {
    const waitUntil = vi.fn();
    scope[REQUEST_CONTEXT_SYMBOLS[1] as symbol] = { get: () => ({ waitUntil }) };

    scheduleAxiomFlush(flushingHandle().handle);

    expect(waitUntil).toHaveBeenCalledTimes(1);
  });

  it("reports when no waitUntil is available, without throwing", () => {
    expect(platformWaitUntil(Promise.resolve())).toBe(false);
    expect(() => scheduleAxiomFlush(flushingHandle().handle)).not.toThrow();
  });

  it("does nothing when Axiom is disabled", () => {
    const waitUntil = vi.fn();
    scope[REQUEST_CONTEXT_SYMBOLS[0] as symbol] = { get: () => ({ waitUntil }) };
    const handle = createAxiomLogger({ runtime: "server", server: { enabled: false, logLevel: "info" } });

    scheduleAxiomFlush(handle);

    expect(waitUntil).not.toHaveBeenCalled();
  });
});
