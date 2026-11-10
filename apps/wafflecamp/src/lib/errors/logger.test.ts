import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { runInNewContext } from "node:vm";

// Mock Sentry
vi.mock("@sentry/nextjs", () => ({
  captureException: vi.fn(),
}));

// Mock next-axiom
vi.mock("next-axiom", () => ({
  log: {
    error: vi.fn(),
    warn: vi.fn(),
    info: vi.fn(),
    debug: vi.fn(),
  },
}));

import * as Sentry from "@sentry/nextjs";
import { log } from "next-axiom";

import { logDebug, logError, logInfo, logWarning } from "./logger";

describe("Logger", () => {
  const originalEnv = process.env.NODE_ENV;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.stubEnv("NODE_ENV", originalEnv);
  });

  describe("logError", () => {
    it("sends to Axiom with error message and fields", () => {
      const error = new Error("Test error");
      logError(error, { action: "testAction", extra: { key: "val" } });

      expect(log.error).toHaveBeenCalledWith("Test error", {
        action: "testAction",
        key: "val",
      });
    });

    it("converts non-Error to string", () => {
      logError("string error");
      expect(log.error).toHaveBeenCalledWith("string error", {});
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

      expect(log.error).toHaveBeenCalled();
      expect(Sentry.captureException).not.toHaveBeenCalled();
    });

    it("can keep Axiom logging while skipping Sentry in production", () => {
      vi.stubEnv("NODE_ENV", "production");
      logError(new Error("Transient network error"), { action: "magicLink" }, { captureSentry: false });

      expect(log.error).toHaveBeenCalledWith("Transient network error", { action: "magicLink" });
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

      expect(log.warn).toHaveBeenCalledWith("Warning msg", {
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

      expect(log.info).toHaveBeenCalledWith("Info msg", {
        action: "infoAction",
        detail: "x",
      });
    });

    it("sends empty fields when no context", () => {
      logInfo("msg");
      expect(log.info).toHaveBeenCalledWith("msg", {});
    });
  });

  describe("logDebug", () => {
    it("sends to Axiom", () => {
      logDebug("Debug msg", { action: "debugAction", extra: { otp: "123" } });

      expect(log.debug).toHaveBeenCalledWith("Debug msg", {
        action: "debugAction",
        otp: "123",
      });
    });
  });

  describe("development mode (line 22 devLog branch)", () => {
    it("uses console.error in development mode instead of Axiom", async () => {
      const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
      vi.stubEnv("NODE_ENV", "development");

      // Reset module cache so re-import re-evaluates IS_LOCAL_DEV = true
      vi.resetModules();
      const { logError: devLogError } = await import("./logger");
      devLogError(new Error("dev error"));

      expect(consoleSpy).toHaveBeenCalled();
      // Axiom log should NOT have been called (devLog uses console.* instead)
      expect(log.error).not.toHaveBeenCalled();

      consoleSpy.mockRestore();
    });
  });
});

it("returns no report ID for filtered browser errors", () => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubGlobal("window", {});
  vi.mocked(Sentry.captureException).mockReturnValue("event-id");
  expect(logError(new Error("OneSignalSDK.sw.js failed"))).toBeUndefined();
  expect(logError(new Error("Hydration Error"))).toBeUndefined();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
