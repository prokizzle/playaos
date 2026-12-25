import { describe, expect, it } from "vitest";

import { parseLogLevel, readBrowserConfig, readServerConfig } from "./config";

describe("parseLogLevel", () => {
  it("defaults to info when unset", () => {
    expect(parseLogLevel(undefined)).toBe("info");
  });

  it("accepts every Axiom level, case-insensitively", () => {
    expect(parseLogLevel("debug")).toBe("debug");
    expect(parseLogLevel("WARN")).toBe("warn");
    expect(parseLogLevel(" error ")).toBe("error");
    expect(parseLogLevel("off")).toBe("off");
  });

  it("falls back to info for an unknown value instead of throwing", () => {
    expect(parseLogLevel("verbose")).toBe("info");
  });
});

describe("readServerConfig", () => {
  it("is disabled when the token is missing", () => {
    const config = readServerConfig({ AXIOM_DATASET: "playa-os" });
    expect(config.enabled).toBe(false);
  });

  it("is disabled when the dataset is missing", () => {
    const config = readServerConfig({ AXIOM_TOKEN: "xaat-test" });
    expect(config.enabled).toBe(false);
  });

  it("is disabled when both are blank strings", () => {
    const config = readServerConfig({ AXIOM_TOKEN: "  ", AXIOM_DATASET: "" });
    expect(config.enabled).toBe(false);
  });

  it("is enabled with a token and a dataset", () => {
    const config = readServerConfig({
      AXIOM_TOKEN: "xaat-test",
      AXIOM_DATASET: "playa-os",
      NEXT_PUBLIC_AXIOM_LOG_LEVEL: "warn",
    });
    expect(config).toEqual({ enabled: true, token: "xaat-test", dataset: "playa-os", logLevel: "warn" });
  });

  it("passes AXIOM_EDGE through when set, trimmed", () => {
    const config = readServerConfig({
      AXIOM_TOKEN: "xaat-test",
      AXIOM_DATASET: "playa-os",
      AXIOM_EDGE: " us-east-1.aws.edge.axiom.co ",
    });
    expect(config.edge).toBe("us-east-1.aws.edge.axiom.co");
  });

  it("omits edge when AXIOM_EDGE is blank", () => {
    const config = readServerConfig({ AXIOM_TOKEN: "xaat-test", AXIOM_DATASET: "playa-os", AXIOM_EDGE: "  " });
    expect(config).not.toHaveProperty("edge");
  });

  it("never reads a NEXT_PUBLIC_ token", () => {
    const config = readServerConfig({ NEXT_PUBLIC_AXIOM_TOKEN: "xaat-public", AXIOM_DATASET: "playa-os" });
    expect(config.enabled).toBe(false);
  });
});

describe("readBrowserConfig", () => {
  it("is disabled unless NEXT_PUBLIC_AXIOM_ENABLED is exactly 'true'", () => {
    expect(readBrowserConfig({}).enabled).toBe(false);
    expect(readBrowserConfig({ enabled: "1" }).enabled).toBe(false);
    expect(readBrowserConfig({ enabled: "true" }).enabled).toBe(true);
  });

  it("reads the log level", () => {
    expect(readBrowserConfig({ enabled: "true", logLevel: "error" }).logLevel).toBe("error");
  });
});
