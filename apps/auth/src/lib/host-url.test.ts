import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { campHostUrl, customDomainHostUrl, marketingAppUrl, platformAppUrl } from "./host-url";

interface Case {
  name: string;
  env: string | "UNSET";
  platformExpected: string | null;
  campExpected: string | null;
}

const CASES: Case[] = [
  {
    name: "default playaos.app produces app/{slug} subdomains",
    env: "playaos.app",
    platformExpected: "https://app.playaos.app/",
    campExpected: "https://camp1.playaos.app/",
  },
  {
    name: "strips :port for localhost dev",
    env: "localhost:3200",
    platformExpected: "https://app.localhost/",
    campExpected: "https://camp1.localhost/",
  },
  {
    name: "strips :port from production-shaped values",
    env: "playaos.app:3200",
    platformExpected: "https://app.playaos.app/",
    campExpected: "https://camp1.playaos.app/",
  },
  {
    name: "rejects empty env (misconfiguration, not a default)",
    env: "",
    platformExpected: null,
    campExpected: null,
  },
  {
    name: "rejects undefined env (no production-host default)",
    env: "UNSET",
    platformExpected: null,
    campExpected: null,
  },
  {
    name: "rejects path-containing env",
    env: "/path",
    platformExpected: null,
    campExpected: null,
  },
  {
    name: "rejects whitespace env",
    env: "foo bar",
    platformExpected: null,
    campExpected: null,
  },
  {
    name: "rejects @-containing env",
    env: "foo@bar",
    platformExpected: null,
    campExpected: null,
  },
  {
    name: "rejects scheme-prefixed env",
    env: "https://playaos.app",
    platformExpected: null,
    campExpected: null,
  },
];

describe("host-url", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_BASE_DOMAIN", "playaos.app");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  describe.each(CASES)("$name", ({ env, platformExpected, campExpected }) => {
    beforeEach(() => {
      if (env === "UNSET") {
        // `vi.unstubAllEnvs()` only undoes prior stubs — if the CI / dev
        // environment has its own NEXT_PUBLIC_BASE_DOMAIN set, the "unset"
        // assertion would silently consume that value. Stub with `undefined`
        // for hermetic test behavior across environments.
        vi.stubEnv("NEXT_PUBLIC_BASE_DOMAIN", undefined as unknown as string);
      } else {
        vi.stubEnv("NEXT_PUBLIC_BASE_DOMAIN", env);
      }
    });

    it("platformAppUrl", () => {
      expect(platformAppUrl()).toBe(platformExpected);
    });

    it("campHostUrl", () => {
      expect(campHostUrl("camp1")).toBe(campExpected);
    });
  });

  // Path-append cases (only need one helper since path handling is shared logic).
  describe("path appending", () => {
    it("platformAppUrl appends the supplied path", () => {
      expect(platformAppUrl("/dashboard")).toBe("https://app.playaos.app/dashboard");
    });

    it("campHostUrl appends the supplied path", () => {
      expect(campHostUrl("camp1", "/dashboard")).toBe("https://camp1.playaos.app/dashboard");
    });
  });

  // Unlike the subdomain builders, the apex is served directly at the base
  // domain — including the port in dev — so marketingAppUrl PRESERVES the port
  // (the dev dashboard lives at localhost:3200, not :80).
  describe("marketingAppUrl", () => {
    it("uses the apex host over https in production", () => {
      vi.stubEnv("NEXT_PUBLIC_BASE_DOMAIN", "playaos.app");
      expect(marketingAppUrl("/dashboard")).toBe("https://playaos.app/dashboard");
    });

    it("preserves the port for localhost dev", () => {
      vi.stubEnv("NEXT_PUBLIC_BASE_DOMAIN", "localhost:3200");
      expect(marketingAppUrl("/dashboard")).toBe("http://localhost:3200/dashboard");
    });

    it("rejects a scheme-prefixed env", () => {
      vi.stubEnv("NEXT_PUBLIC_BASE_DOMAIN", "https://playaos.app");
      expect(marketingAppUrl()).toBeNull();
    });
  });

  describe("customDomainHostUrl", () => {
    it("builds https URLs for verified hostnames", () => {
      expect(customDomainHostUrl("wafflecamp.com", "/member")).toBe("https://wafflecamp.com/member");
      expect(customDomainHostUrl("WaffleCamp.com.", "/")).toBe("https://wafflecamp.com/");
    });

    it("rejects unsafe hostnames", () => {
      expect(customDomainHostUrl("evil.com#", "/")).toBeNull();
      expect(customDomainHostUrl("localhost", "/")).toBeNull();
      expect(customDomainHostUrl("", "/")).toBeNull();
    });
  });
});
