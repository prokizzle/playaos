import { describe, expect, it } from "vitest";

import { dnsInstructions, normalizeHostname, VERCEL_CNAME_TARGET } from "./domains";

describe("normalizeHostname", () => {
  it("lowercases and strips scheme/path/port", () => {
    expect(normalizeHostname("HTTPS://WaffleCamp.com/path?x=1")).toBe("wafflecamp.com");
    expect(normalizeHostname("wafflecamp.com.")).toBe("wafflecamp.com");
  });

  it("rejects junk", () => {
    expect(normalizeHostname("")).toBeNull();
    expect(normalizeHostname("not a host")).toBeNull();
    expect(normalizeHostname("http://user:pass@evil.com")).toBeNull();
    expect(normalizeHostname("localhost")).toBeNull();
  });
});

describe("dnsInstructions", () => {
  it("recommends CNAME for multi-label hosts and apex hint for short hosts", () => {
    expect(dnsInstructions("app.wafflecamp.com")).toEqual({
      cname: { type: "CNAME", name: "app", value: VERCEL_CNAME_TARGET },
      apexHint: null,
      vercelRecords: null,
    });
    expect(dnsInstructions("auth.camp.example.com").cname).toEqual({
      type: "CNAME",
      name: "auth.camp",
      value: VERCEL_CNAME_TARGET,
    });
    const apex = dnsInstructions("wafflecamp.com");
    expect(apex.cname).toBeNull();
    expect(apex.apexHint).toMatch(/Apex domain/i);
  });

  it("prefers Vercel verification records when present", () => {
    const out = dnsInstructions("wafflecamp.com", [
      { type: "A", domain: "wafflecamp.com", value: "76.76.21.21", reason: "pending_domain_verification" },
    ]);
    expect(out.cname).toBeNull();
    expect(out.vercelRecords).toEqual([{ type: "A", domain: "wafflecamp.com", value: "76.76.21.21" }]);
  });
});
