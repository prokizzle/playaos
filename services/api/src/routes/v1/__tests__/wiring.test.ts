/**
 * Wiring guard: every v1 sub-router must apply `withApiKey()` so the
 * apiKeyAuth + rateLimitByPlan middleware pair runs together. A future
 * router copy-paste that uses bare `apiKeyAuth()` would silently exempt
 * itself from rate limiting — this test catches that at lint time.
 *
 * It's intentionally a static-source check rather than a request-driven
 * integration test: the integration version would require booting the
 * full Hono app + mocking validateApiKey + checkRateLimit per route, and
 * doesn't actually catch the regression any earlier than this does.
 */

import { describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROUTERS = [
  "applications",
  "bikes",
  "contacts",
  "dues",
  "members",
  "notifications",
  "org",
  "payments",
  "realtime",
  "shelters",
  "shifts",
] as const;
const __dirname = dirname(fileURLToPath(import.meta.url));

describe("v1 router wiring", () => {
  for (const name of ROUTERS) {
    it(`${name} router applies withApiKey() (auth + rate limit together)`, () => {
      const path = resolve(__dirname, `../${name}.ts`);
      const source = readFileSync(path, "utf8");

      expect(source).toContain("withApiKey");
      expect(source).toMatch(/\.use\("\*",\s*\.\.\.withApiKey\(\)\)/);

      // Belt-and-suspenders: if someone re-introduces a bare apiKeyAuth()
      // call inside any `.use("*", ...)` (including multi-arg variants like
      // `.use("*", apiKeyAuth(), foo())`), the auth would run twice and the
      // test setup is suspect. Use a non-greedy span between `.use("*",` and
      // `apiKeyAuth(`, on either side of any whitespace or other middleware.
      expect(source).not.toMatch(/\.use\("\*",[\s\S]*?\bapiKeyAuth\(\)/);
    });
  }
});
