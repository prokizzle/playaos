import { verifySupabaseJwt } from "@playa-os/auth";
import { getMemberProfileForSupabaseUser } from "@playa-os/db";
import type { Role } from "@playa-os/shared/types";
import type { Context, MiddlewareHandler } from "hono";

import { ForbiddenError, UnauthenticatedError } from "../lib/errors";
import { getApiKey } from "./api-key-auth";

/**
 * Header carrying the acting member's Supabase session JWT. Sent alongside the
 * org API key in `Authorization: Bearer pk_live_*`; the two are deliberately
 * separate headers so the org credential and the person credential cannot be
 * confused for one another.
 */
export const MEMBER_TOKEN_HEADER = "X-PlayaOS-Member-Token";

/** The acting member, resolved from (org key's orgId, member token's sub). */
export interface MemberContext {
  profileId: string;
  supabaseUserId: string;
  role: Role;
  status: string | null;
  email: string | null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Typed as Record<Role, true> so that adding a variant to `Role` fails this
// file's typecheck (missing key) rather than silently locking that role out.
// `profiles.role` is nullable in the schema; a NULL role authorizes nothing.
const MEMBER_ROLES: Record<Role, true> = { super_admin: true, admin: true, member: true, applicant: true };

function isRole(value: string | null): value is Role {
  return value !== null && Object.hasOwn(MEMBER_ROLES, value);
}

/**
 * Member-context middleware for the org-key API (PLA-1193).
 *
 * The org API key acts as the camp, not as a person, so on its own the API
 * cannot scope a response to whoever is signed in. This middleware adds the
 * person: a verified Supabase JWT names the user (`sub`), the already-validated
 * API key names the org, and the profile is resolved by `(orgId, sub)` — the
 * same resolution the portal's `requireOrgContext()` performs. Identity is
 * therefore cryptographic (a credential the user holds), never an id asserted
 * by the calling app.
 *
 * Why not read org claims off the token: the custom access-token hook only
 * injects `org_id`/`profile_id`/`profile_role` for OAuth-client tokens. A
 * login-session JWT carries `sub` and nothing tenant-scoped, and a user can hold
 * a profile in several orgs, so the org has to come from the key.
 *
 * Fail-closed rules:
 * - No header → pass through with no member context. This is an org-level call;
 *   `requireMember(c)` in a member-scoped handler is what turns "absent" into 401.
 * - Header present but the token does not verify → 401. A presented-but-bad
 *   token must never silently downgrade to an org-level call.
 * - Token verifies but the user has no profile in the key's org → 403.
 * - No unverified-decode fallback, even outside production. `auth.ts` has one
 *   for dev convenience; a member-scoping credential does not get one.
 *
 * Ordering: must run after `apiKeyAuth()` — it reads the org from `getApiKey(c)`
 * and throws if that context is missing. Use `withApiKeyAndMember()`.
 */
export function memberAuth(): MiddlewareHandler {
  return async (c: Context, next) => {
    const raw = c.req.header(MEMBER_TOKEN_HEADER)?.trim();
    if (!raw) {
      await next();
      return;
    }

    // Throws UnauthenticatedError if apiKeyAuth has not run — the ordering guard.
    const { orgId } = getApiKey(c);

    const result = await verifySupabaseJwt(raw);
    if (!result.ok) {
      throw new UnauthenticatedError(`Member token invalid: ${result.reason}`);
    }

    const supabaseUserId = result.claims.sub;
    if (!UUID_RE.test(supabaseUserId)) {
      throw new UnauthenticatedError("Member token invalid: malformed subject");
    }

    const profile = await getMemberProfileForSupabaseUser(supabaseUserId, orgId);
    if (!profile) {
      throw new ForbiddenError("Member is not part of this organization");
    }
    if (!isRole(profile.role)) {
      // Fail closed: a profile row with no (or an unknown) role cannot be scoped to.
      throw new ForbiddenError("Member profile has no role in this organization");
    }

    c.set("member", {
      profileId: profile.id,
      supabaseUserId,
      role: profile.role,
      status: profile.status ?? null,
      email: typeof result.claims.email === "string" ? result.claims.email : null,
    });

    await next();
  };
}

/** The acting member if a valid member token was presented, else `null`. */
export function getMember(c: Context): MemberContext | null {
  return c.get("member") ?? null;
}

/**
 * Assert a member token was presented and resolved. Call from any handler that
 * returns per-member data: this is the fail-closed accessor that makes the
 * unscoped call impossible rather than merely discouraged.
 */
export function requireMember(c: Context): MemberContext {
  const member = getMember(c);
  if (!member) {
    throw new UnauthenticatedError(`Member token required (${MEMBER_TOKEN_HEADER})`);
  }
  return member;
}
