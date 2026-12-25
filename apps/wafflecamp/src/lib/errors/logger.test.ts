import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { runInNewContext } from "node:vm";

// Mock Sentry
vi.mock("@sentry/nextjs", () => ({
  captureException: vi.fn(),
}));

// Mock the Axiom emitter. `axiomState.enabled` stands in for AXIOM_TOKEN + AXIOM_DATASET being set.
const axiomState = vi.hoisted(() => ({ enabled: true }));
vi.mock("../axiom/logger", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../axiom/logger")>()),
  emitAxiomLog: vi.fn(),
  isAxiomEnabled: () => axiomState.enabled,
  axiomLogLevel: () => "info",
}));

import * as Sentry from "@sentry/nextjs";

import { emitAxiomLog } from "../axiom/logger";
import { logDebug, logError, logInfo, logWarning } from "./logger";

describe("Logger", () => {
  const originalEnv = process.env.NODE_ENV;

  beforeEach(() => {
    vi.clearAllMocks();
    axiomState.enabled = true;
  });

  afterEach(() => {
    vi.stubEnv("NODE_ENV", originalEnv);
  });

  describe("logError", () => {
    it("writes to console.error even when Axiom is enabled, so Vercel runtime logs keep the line", () => {
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
      logError(new Error("Test error"), { action: "testAction" });

      expect(errorSpy).toHaveBeenCalledWith("Test error", { action: "testAction" });
      expect(emitAxiomLog).toHaveBeenCalledWith("error", "Test error", { action: "testAction" });
      errorSpy.mockRestore();
    });

    it("sends to Axiom with error message and fields", () => {
      const error = new Error("Test error");
      logError(error, { action: "testAction", extra: { key: "val" } });

      expect(emitAxiomLog).toHaveBeenCalledWith("error", "Test error", {
        action: "testAction",
        key: "val",
      });
    });

    it("converts non-Error to string", () => {
      logError("string error");
      expect(emitAxiomLog).toHaveBeenCalledWith("error", "string error", {});
    });

    it("sends to Sentry in production", () => {
      vi.stubEnv("NODE_ENV", "production");
      const error = new Error("Prod error");
      logError(error, { action: "testAction", userId: "user-123" });

      expect(Sentry.captureException).toHaveBeenCalledWith(error, {
        tags: { action: "testAction" },
        user: { id: "user-123" },
        extra: { originalError: error },
      });
    });

    it("does NOT send to Sentry in development", () => {
      vi.stubEnv("NODE_ENV", "development");
      logError(new Error("Dev error"));

      expect(emitAxiomLog).toHaveBeenCalledWith("error", "Dev error", {});
      expect(Sentry.captureException).not.toHaveBeenCalled();
    });

    it("can keep Axiom logging while skipping Sentry in production", () => {
      vi.stubEnv("NODE_ENV", "production");
      logError(new Error("Transient network error"), { action: "magicLink" }, { captureSentry: false });

      expect(emitAxiomLog).toHaveBeenCalledWith("error", "Transient network error", { action: "magicLink" });
      expect(Sentry.captureException).not.toHaveBeenCalled();
    });

    it("sends to Sentry without optional fields", () => {
      vi.stubEnv("NODE_ENV", "production");
      logError(new Error("E"));

      expect(Sentry.captureException).toHaveBeenCalledWith(expect.any(Error), {
        tags: undefined,
        user: undefined,
        extra: { originalError: expect.any(Error) },
      });
    });

    it("wraps non-Error values in Error for Sentry", () => {
      vi.stubEnv("NODE_ENV", "production");
      logError("string error");

      expect(Sentry.captureException).toHaveBeenCalledWith(
        expect.objectContaining({ message: "string error" }),
        expect.objectContaining({ extra: { originalError: "string error" } }),
      );
    });

    it("wraps plain objects in Error for Sentry", () => {
      vi.stubEnv("NODE_ENV", "production");
      const objError = { code: "PGRST301", message: "JWT expired" };
      logError(objError);

      const captured = vi.mocked(Sentry.captureException).mock.calls[0][0] as Error;
      expect(captured).toBeInstanceOf(Error);
      expect(captured.message).toContain("PGRST301");
      expect(captured.message).toContain("JWT expired");
    });

    it("unwraps cross-realm Errors instead of serializing them to '{}'", () => {
      vi.stubEnv("NODE_ENV", "production");
      // A genuine cross-realm Error, as produced by a Safari extension: instanceof
      // fails, and JSON.stringify yields "{}" because message/stack are non-enumerable.
      const crossRealm = runInNewContext("new Error('cross realm boom')") as Error;
      expect(crossRealm instanceof Error).toBe(false);

      logError(crossRealm);

      const captured = vi.mocked(Sentry.captureException).mock.calls[0][0] as Error;
      expect(captured).toBeInstanceOf(Error);
      expect(captured.message).toBe("cross realm boom");
      expect(captured.message).not.toBe("{}");
    });

    it("keeps the stack from a cross-realm Error", () => {
      vi.stubEnv("NODE_ENV", "production");
      const crossRealm = runInNewContext("new Error('with stack')") as Error;

      logError(crossRealm);

      const captured = vi.mocked(Sentry.captureException).mock.calls[0][0] as Error;
      expect(captured.stack).toBe(crossRealm.stack);
    });
  });

  describe("logWarning", () => {
    it("sends to Axiom", () => {
      logWarning("Warning msg", { action: "warnAction" });

      expect(emitAxiomLog).toHaveBeenCalledWith("warn", "Warning msg", {
        action: "warnAction",
      });
    });

    it("does NOT send to Sentry", () => {
      vi.stubEnv("NODE_ENV", "production");
      logWarning("Warning msg");

      expect(Sentry.captureException).not.toHaveBeenCalled();
    });
  });

  describe("logInfo", () => {
    it("sends to Axiom", () => {
      logInfo("Info msg", { action: "infoAction", extra: { detail: "x" } });

      expect(emitAxiomLog).toHaveBeenCalledWith("info", "Info msg", {
        action: "infoAction",
        detail: "x",
      });
    });

    it("sends empty fields when no context", () => {
      logInfo("msg");
      expect(emitAxiomLog).toHaveBeenCalledWith("info", "msg", {});
    });
  });

  describe("logDebug", () => {
    it("sends to Axiom", () => {
      logDebug("Debug msg", { action: "debugAction", extra: { otp: "123" } });

      expect(emitAxiomLog).toHaveBeenCalledWith("debug", "Debug msg", {
        action: "debugAction",
        otp: "123",
      });
    });
  });

  describe("without Axiom configured", () => {
    beforeEach(() => {
      axiomState.enabled = false;
    });

    it("mirrors every level, debug included, to the console in development", () => {
      vi.stubEnv("NODE_ENV", "development");
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
      const debugSpy = vi.spyOn(console, "debug").mockImplementation(() => undefined);

      logError(new Error("dev error"), { action: "a" });
      logWarning("careful");
      logDebug("middleware detail");

      expect(errorSpy).toHaveBeenCalledWith("dev error", { action: "a" });
      expect(warnSpy).toHaveBeenCalledWith("careful", {});
      expect(debugSpy).toHaveBeenCalledWith("middleware detail", {});
      expect(emitAxiomLog).not.toHaveBeenCalled();
      vi.restoreAllMocks();
    });

    it("drops debug lines below the configured level outside local dev", () => {
      vi.stubEnv("NODE_ENV", "production");
      const debugSpy = vi.spyOn(console, "debug").mockImplementation(() => undefined);
      logDebug("below threshold");
      expect(debugSpy).not.toHaveBeenCalled();
      vi.restoreAllMocks();
    });

    it("stays quiet under test", () => {
      vi.stubEnv("NODE_ENV", "test");
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
      logWarning("quiet");
      expect(warnSpy).not.toHaveBeenCalled();
      vi.restoreAllMocks();
    });
  });
});
