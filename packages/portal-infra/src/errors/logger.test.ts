import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { runInNewContext } from "node:vm";

// Mock Sentry
vi.mock("@sentry/nextjs", () => ({
  captureException: vi.fn(),
  addBreadcrumb: vi.fn(),
}));

// Mock the Axiom emitter. `axiomState.enabled` stands in for AXIOM_TOKEN + AXIOM_DATASET being set.
const axiomState = vi.hoisted(() => ({ enabled: true, logLevel: "info" as const }));
vi.mock("../axiom/logger", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../axiom/logger")>()),
  emitAxiomLog: vi.fn(),
  isAxiomEnabled: () => axiomState.enabled,
  axiomLogLevel: () => axiomState.logLevel,
}));

import * as Sentry from "@sentry/nextjs";

import { emitAxiomLog } from "../axiom/logger";
import { AuthError, ForbiddenError, NotFoundError, ValidationError } from "./errors";
import { logDebug, logError, logInfo, logWarning } from "./logger";

describe("Logger", () => {
  let consoleSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    axiomState.enabled = true;
    consoleSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("logError", () => {
    it("sends to Axiom with error message and fields", () => {
      const error = new Error("Test error");
      logError(error, { action: "testAction", extra: { key: "val" } });

      expect(emitAxiomLog).toHaveBeenCalledWith("error", "Test error", {
        action: "testAction",
        key: "val",
      });
    });

    it("writes to console.error", () => {
      const error = new Error("Test error");
      logError(error, { action: "testAction" });

      expect(consoleSpy).toHaveBeenCalledWith("Test error", { action: "testAction" });
    });

    it("converts non-Error to string", () => {
      logError("string error");
      expect(emitAxiomLog).toHaveBeenCalledWith("error", "string error", {});
      expect(consoleSpy).toHaveBeenCalledWith("string error", {});
    });

    it("sends to Sentry in all environments", () => {
      const error = new Error("Any env error");
      logError(error, { action: "testAction", userId: "user-123" });

      expect(Sentry.addBreadcrumb).toHaveBeenCalledWith(
        expect.objectContaining({ category: "server-action", message: "testAction", level: "error" }),
      );
      expect(Sentry.captureException).toHaveBeenCalledWith(error, {
        tags: { action: "testAction" },
        user: { id: "user-123" },
        extra: { originalError: error },
      });
    });

    it("merges caller tags after the action tag", () => {
      const error = new Error("Tagged");
      logError(error, { action: "job.type", tags: { eventId: "event-1", reminderType: "payment" } });

      expect(Sentry.captureException).toHaveBeenCalledWith(
        error,
        expect.objectContaining({ tags: { action: "job.type", eventId: "event-1", reminderType: "payment" } }),
      );
    });

    it("sends to Sentry even in development (SDK enabled flag gates it)", () => {
      const error = new Error("Dev error");
      logError(error);

      expect(emitAxiomLog).toHaveBeenCalledWith("error", "Dev error", {});
      expect(consoleSpy).toHaveBeenCalled();
      expect(Sentry.captureException).toHaveBeenCalled();
    });

    it("does NOT send ActionError subclasses to Sentry", () => {
      const cases = [
        new ValidationError("Required field"),
        new AuthError("Not authenticated"),
        new ForbiddenError("Permission denied"),
        new NotFoundError("Profile"),
      ];
      for (const error of cases) {
        logError(error, { action: "testAction" });
        expect(Sentry.captureException).not.toHaveBeenCalled();
        expect(Sentry.addBreadcrumb).not.toHaveBeenCalled();
      }
      expect(emitAxiomLog).toHaveBeenCalledTimes(cases.length);
      expect(consoleSpy).toHaveBeenCalledTimes(cases.length);
    });

    it("ActionError still logs to console and Axiom", () => {
      const error = new ValidationError("Bad input");
      logError(error, { action: "submit" });

      expect(consoleSpy).toHaveBeenCalledWith(
        "Bad input",
        expect.objectContaining({ action: "submit", code: "VALIDATION" }),
      );
      expect(emitAxiomLog).toHaveBeenCalledWith(
        "error",
        "Bad input",
        expect.objectContaining({ action: "submit", code: "VALIDATION" }),
      );
    });

    it("sends to Sentry without optional fields", () => {
      logError(new Error("E"));

      expect(Sentry.captureException).toHaveBeenCalledWith(expect.any(Error), {
        tags: undefined,
        user: undefined,
        extra: { originalError: expect.any(Error) },
      });
    });

    it("wraps non-Error values in Error for Sentry", () => {
      logError("string error");

      expect(Sentry.captureException).toHaveBeenCalledWith(
        expect.objectContaining({ message: "string error" }),
        expect.objectContaining({ extra: { originalError: "string error" } }),
      );
    });

    it("wraps plain objects in Error for Sentry", () => {
      const objError = { code: "PGRST301", message: "JWT expired" };
      logError(objError);

      const captured = vi.mocked(Sentry.captureException).mock.calls[0][0] as Error;
      expect(captured).toBeInstanceOf(Error);
      expect(captured.message).toContain("PGRST301");
      expect(captured.message).toContain("JWT expired");
    });

    it("unwraps cross-realm Errors instead of serializing them to '{}'", () => {
      // A genuine cross-realm Error, as produced by a Safari extension: instanceof
      // fails, and JSON.stringify yields "{}" because message/stack are non-enumerable.
      const crossRealm = runInNewContext("new Error('cross realm boom')") as {
        message?: unknown;
        stack?: unknown;
      };
      expect(crossRealm instanceof Error).toBe(false);

      logError(crossRealm);

      const captured = vi.mocked(Sentry.captureException).mock.calls[0][0] as Error;
      expect(captured).toBeInstanceOf(Error);
      expect(captured.message).toBe("cross realm boom");
      expect(captured.message).not.toBe("{}");
    });

    it("keeps the stack from a cross-realm Error", () => {
      const crossRealm = runInNewContext("new Error('with stack')") as {
        message?: unknown;
        stack?: unknown;
      };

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
    let warnSpy: ReturnType<typeof vi.spyOn>;
    let infoSpy: ReturnType<typeof vi.spyOn>;
    let debugSpy: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
      axiomState.enabled = false;
      vi.stubEnv("NODE_ENV", "development");
      warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
      infoSpy = vi.spyOn(console, "info").mockImplementation(() => undefined);
      debugSpy = vi.spyOn(console, "debug").mockImplementation(() => undefined);
    });

    afterEach(() => {
      vi.unstubAllEnvs();
    });

    it("mirrors warnings and info to the console so local dev still sees them", () => {
      logWarning("Warning msg", { action: "warnAction" });
      logInfo("Info msg", { extra: { detail: "x" } });

      expect(warnSpy).toHaveBeenCalledWith("Warning msg", { action: "warnAction" });
      expect(infoSpy).toHaveBeenCalledWith("Info msg", { detail: "x" });
    });

    it("mirrors debug lines in local dev", () => {
      logDebug("Debug msg");
      expect(debugSpy).toHaveBeenCalledWith("Debug msg", {});
    });

    it("does not mirror debug lines below the configured level outside local dev", () => {
      vi.stubEnv("NODE_ENV", "production");
      logDebug("Debug msg");
      expect(debugSpy).not.toHaveBeenCalled();
    });

    it("does not print logError twice", () => {
      logError(new Error("once"));
      expect(consoleSpy).toHaveBeenCalledTimes(1);
    });

    it("stays quiet under test", () => {
      vi.stubEnv("NODE_ENV", "test");
      logWarning("quiet");
      expect(warnSpy).not.toHaveBeenCalled();
    });
  });

  describe("with Axiom configured", () => {
    it("does not mirror to the console", () => {
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
      vi.stubEnv("NODE_ENV", "development");
      logWarning("sent to Axiom only");
      expect(warnSpy).not.toHaveBeenCalled();
      vi.unstubAllEnvs();
    });
  });
});
