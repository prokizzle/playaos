/**
 * Wiring guard: every v1 sub-router must apply `withApiKey()` (or its
 * member-aware superset `withApiKeyAndMember()`, PLA-1195) so the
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
  "accounts",
  "announcements",
  "applications",
  "applications-admin",
  "audit",
  "bike-rentals",
  "bikes",
  "bookkeeping",
  "budget",
  "checkins",
  "contacts",
  "documents",
  "dues",
  "export",
  "givebutter",
  "groups",
  "inventory",
  "kitchen",
  "logistics",
  "meetings",
  "members",
  "notifications",
  "onboarding",
  "org",
  "packing",
  "payments",
  "realtime",
  "referrals",
  "reports",
  "scheduling",
  "scholarships",
  "shelters",
  "shifts",
  "tasks",
  "tickets",
  "vehicle-passes",
  "vendors",
] as const;
const __dirname = dirname(fileURLToPath(import.meta.url));

describe("v1 router wiring", () => {
  for (const name of ROUTERS) {
    it(`${name} router applies withApiKey() or withApiKeyAndMember() (auth + rate limit together)`, () => {
      const path = resolve(__dirname, `../${name}.ts`);
      const source = readFileSync(path, "utf8");

      expect(source).toContain("withApiKey");
      expect(source).toMatch(/\.use\("\*",\s*\.\.\.withApiKey(AndMember)?\(\)\)/);

      // A router that scopes to the acting member must run memberAuth(), which
      // only withApiKeyAndMember() installs — otherwise requireMember() 401s
      // every call (PLA-1195).
      if (/\b(requireMember|requireAdminMember|scopeToMember|resolveMemberTarget|canAccessMemberRow)\(/.test(source)) {
        expect(source).toMatch(/\.use\("\*",\s*\.\.\.withApiKeyAndMember\(\)\)/);
      }

      // Belt-and-suspenders: if someone re-introduces a bare apiKeyAuth()
      // call inside any `.use("*", ...)` (including multi-arg variants like
      // `.use("*", apiKeyAuth(), foo())`), the auth would run twice and the
      // test setup is suspect. Use a non-greedy span between `.use("*",` and
      // `apiKeyAuth(`, on either side of any whitespace or other middleware.
      expect(source).not.toMatch(/\.use\("\*",[\s\S]*?\bapiKeyAuth\(\)/);
    });
  }

  // membersRouter exposes `/members/{id}`; routers that register literal
  // `/members/<resource>` paths (documents, bikes, shelters, referrals) must be
  // mounted BEFORE membersRouter, or Hono's mounted-sub-app matching lets the
  // `{id}` param route swallow those literals (uuid validation 400s instead of
  // the intended handler running). Guard the mount order statically.
  it("mounts membersRouter after routers with literal /members/* routes", () => {
    const source = readFileSync(resolve(__dirname, "../index.ts"), "utf8");
    const mountOf = (router: string) => {
      const re = new RegExp(`v1Router\\.route\\("/",\\s*${router}\\)`, "g");
      const matches = [...source.matchAll(re)];
      return { count: matches.length, index: matches.length ? matches[matches.length - 1].index : -1 };
    };

    const members = mountOf("membersRouter");
    expect(members.count).toBe(1); // a second mount would defeat the ordering guarantee
    // Routers that register literal `/members/<resource>` paths must mount before
    // membersRouter. Only the currently-mounted ones are asserted; the rest
    // (documents/referrals) land via their own PRs and are guarded by count > 0.
    for (const after of ["bikesRouter", "sheltersRouter", "documentsRouter", "referralsRouter"]) {
      const m = mountOf(after);
      if (m.count > 0) expect(m.index).toBeLessThan(members.index);
    }
  });

  // PLA-1206: api-client bikes.get called GET /bikes/{id} while only PATCH was registered.
  // Full v1 SDK↔route parity (embed-style PLA-1199) is still open; pin this known drift.
  it("registers GET /bikes/{id} for api-client bikes.get (PLA-1206)", () => {
    const bikes = readFileSync(resolve(__dirname, "../bikes.ts"), "utf8");
    // Anchor to getBikeRoute so method:get cannot match listRoute's GET /bikes.
    expect(bikes).toMatch(
      /const getBikeRoute = createRoute\(\{[\s\S]*?method:\s*"get"[\s\S]*?path:\s*"\/bikes\/\{id\}"/,
    );

    const client = readFileSync(resolve(__dirname, "../../../../../../packages/api-client/src/client.ts"), "utf8");
    expect(client).toMatch(/\/bikes\/\$\{encodeURIComponent\(id\)\}/);
  });

  // PLA-1232 / gap G10: member fleet rental cancel must stay wired to bikes.cancelRental.
  it("registers DELETE /members/bikes/{rentalId} for api-client bikes.cancelRental (PLA-1232)", () => {
    const bikes = readFileSync(resolve(__dirname, "../bikes.ts"), "utf8");
    expect(bikes).toMatch(
      /const cancelRentalRoute = createRoute\(\{[\s\S]*?method:\s*"delete"[\s\S]*?path:\s*"\/members\/bikes\/\{rentalId\}"/,
    );

    const client = readFileSync(resolve(__dirname, "../../../../../../packages/api-client/src/client.ts"), "utf8");
    expect(client).toMatch(/\/members\/bikes\/\$\{encodeURIComponent\(rentalId\)\}/);
    expect(client).toMatch(/cancelRental:/);
  });

  // PLA-1204: camp packing layer must stay wired to packing.campItems.* on the client.
  it("registers GET/PUT /packing/camp-items for api-client packing.campItems (PLA-1204)", () => {
    const packing = readFileSync(resolve(__dirname, "../packing.ts"), "utf8");
    expect(packing).toMatch(
      /const listCampItemsRoute = createRoute\(\{[\s\S]*?method:\s*"get"[\s\S]*?path:\s*"\/packing\/camp-items"/,
    );
    expect(packing).toMatch(
      /const upsertCampItemRoute = createRoute\(\{[\s\S]*?method:\s*"put"[\s\S]*?path:\s*"\/packing\/camp-items"/,
    );

    const client = readFileSync(resolve(__dirname, "../../../../../../packages/api-client/src/client.ts"), "utf8");
    expect(client).toMatch(/\/packing\/camp-items/);
    expect(client).toMatch(/campItems:\s*\{/);
  });
});
