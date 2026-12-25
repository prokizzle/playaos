import { vi } from "vitest";

/**
 * Shared member-token test plumbing for the v1 route suites (PLA-1195).
 *
 * Route tests mock `@playa-os/auth` and `@playa-os/db`; the two mocks below are
 * what those factories hand to `memberAuth()`. `asMember()` primes both so a
 * request carrying `X-PlayaOS-Member-Token` resolves to a profile with the
 * given role, and returns the header to spread into the request.
 *
 * Wire-up in a test file (the factories are hoisted, so they import this
 * module lazily):
 *
 *   vi.mock("@playa-os/auth", async () => ({
 *     verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
 *   }));
 *   // and inside the @playa-os/db factory:
 *   getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
 */
export const verifySupabaseJwtMock = vi.fn();

/**
 * The real rate-limit policy exports `rateLimitByKey()` reads from `@playa-os/db`
 * (default limits and bucket names). Spread into a partial `@playa-os/db` mock
 * whose suite sends member tokens, so the limiter picks real buckets instead of
 * hitting a missing mock export:
 *
 *   ...(await (await import("./member-token-helpers")).actualRateLimitPolicy()),
 */
export async function actualRateLimitPolicy() {
  const db = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    DEFAULT_KEY_REQUESTS_PER_MINUTE: db.DEFAULT_KEY_REQUESTS_PER_MINUTE,
    DEFAULT_MEMBER_REQUESTS_PER_MINUTE: db.DEFAULT_MEMBER_REQUESTS_PER_MINUTE,
    MEMBERS_CEILING_MULTIPLIER: db.MEMBERS_CEILING_MULTIPLIER,
    KEY_BUCKET: db.KEY_BUCKET,
    MEMBERS_BUCKET: db.MEMBERS_BUCKET,
    memberBucket: db.memberBucket,
  };
}
export const getMemberProfileForSupabaseUserMock = vi.fn();

export const MEMBER_TOKEN_HEADER = "X-PlayaOS-Member-Token";
/** The acting member's Supabase user id (`sub`). */
export const SELF_SUB = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
/** The acting member's profile id in the key's org. */
export const SELF_PROFILE_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
/** Some other member of the same org. */
export const OTHER_PROFILE_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

export type MemberRole = "super_admin" | "admin" | "member" | "applicant";

/**
 * Prime the member mocks for a caller with `role` and return the header to
 * send. `profileId` defaults to SELF_PROFILE_ID.
 */
export function asMember(role: MemberRole = "member", profileId: string = SELF_PROFILE_ID) {
  verifySupabaseJwtMock.mockResolvedValue({
    ok: true,
    claims: { sub: SELF_SUB, aud: "authenticated", role: "authenticated", email: "member@example.com" },
  });
  getMemberProfileForSupabaseUserMock.mockResolvedValue({ id: profileId, role, status: "active" });
  return { [MEMBER_TOKEN_HEADER]: "member-jwt" };
}

export const asAdmin = () => asMember("admin");

/** Admin role but deactivated — should fail requireAdminMember (403). */
export function asInactiveAdmin(profileId: string = SELF_PROFILE_ID) {
  verifySupabaseJwtMock.mockResolvedValue({
    ok: true,
    claims: { sub: SELF_SUB, aud: "authenticated", role: "authenticated", email: "admin@example.com" },
  });
  getMemberProfileForSupabaseUserMock.mockResolvedValue({ id: profileId, role: "admin", status: "inactive" });
  return { [MEMBER_TOKEN_HEADER]: "member-jwt" };
}

/** Admin role but not yet approved/active — elevated camp actions should 403. */
export function asPendingAdmin(profileId: string = SELF_PROFILE_ID) {
  verifySupabaseJwtMock.mockResolvedValue({
    ok: true,
    claims: { sub: SELF_SUB, aud: "authenticated", role: "authenticated", email: "admin@example.com" },
  });
  getMemberProfileForSupabaseUserMock.mockResolvedValue({ id: profileId, role: "admin", status: "registered" });
  return { [MEMBER_TOKEN_HEADER]: "member-jwt" };
}

/** The member-token header alone (mocks must be primed via `asMember`/`asAdmin`). */
export const MEMBER_HEADER = { [MEMBER_TOKEN_HEADER]: "member-jwt" } as const;
