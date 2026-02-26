import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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
    process.env.NODE_ENV = originalEnv;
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
      process.env.NODE_ENV = "production";
      const error = new Error("Prod error");
      logError(error, { action: "testAction", userId: "user-123" });

      expect(Sentry.captureException).toHaveBeenCalledWith(error, {
        tags: { action: "testAction" },
        user: { id: "user-123" },
        extra: { originalError: error },
      });
    });

    it("does NOT send to Sentry in development", () => {
      process.env.NODE_ENV = "development";
      logError(new Error("Dev error"));

      expect(log.error).toHaveBeenCalled();
      expect(Sentry.captureException).not.toHaveBeenCalled();
    });

    it("sends to Sentry without optional fields", () => {
      process.env.NODE_ENV = "production";
      logError(new Error("E"));

      expect(Sentry.captureException).toHaveBeenCalledWith(expect.any(Error), {
        tags: undefined,
        user: undefined,
        extra: { originalError: expect.any(Error) },
      });
    });

    it("wraps non-Error values in Error for Sentry", () => {
      process.env.NODE_ENV = "production";
      logError("string error");

      expect(Sentry.captureException).toHaveBeenCalledWith(
        expect.objectContaining({ message: "string error" }),
        expect.objectContaining({ extra: { originalError: "string error" } }),
      );
    });

    it("wraps plain objects in Error for Sentry", () => {
      process.env.NODE_ENV = "production";
      const objError = { code: "PGRST301", message: "JWT expired" };
      logError(objError);

      const captured = vi.mocked(Sentry.captureException).mock.calls[0][0] as Error;
      expect(captured).toBeInstanceOf(Error);
      expect(captured.message).toContain("PGRST301");
      expect(captured.message).toContain("JWT expired");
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
      process.env.NODE_ENV = "production";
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
});
