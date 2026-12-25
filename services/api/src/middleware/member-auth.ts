import { verifySupabaseJwt } from "@playa-os/auth";
import { getMemberProfileForSupabaseUser, isAccountDeletionPending, isOAuthClientBoundToOrg } from "@playa-os/db";
import { isActiveProfileStatus } from "@playa-os/db/profile-status";
import type { Role } from "@playa-os/shared/types";
import type { Context, MiddlewareHandler } from "hono";

import { ForbiddenError, UnauthenticatedError, ValidationError } from "../lib/errors";
import "../types/hono-env";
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
 * - Token carries `client_id` that is not a live `oauth_clients` row in the
 *   key's org → 403 (PLA-1381 / ADR-102). Dynamic Client Registration is on,
 *   so without this a token minted for any self-registered client would act
 *   as a member token. Plain session tokens (no `client_id`) are unaffected.
 * - No unverified-decode fallback, even outside production. `auth.ts` has one
 *   for dev convenience; a member-scoping credential does not get one.
 *
 * Ordering: must run after `apiKeyAuth()` — it reads the org from `getApiKey(c)`
 * and throws if that context is missing. Use `withApiKeyAndMember()`.
 */
export function memberAuth(): MiddlewareHandler {
  return async (c: Context, next) => {
    // PLA-1207: stacked withApiKeyAndMember() mounts would re-verify the JWT
    // once per preceding member-aware router. Skip when already resolved.
    if (c.get("member")) {
      await next();
      return;
    }

    const raw = c.req.header(MEMBER_TOKEN_HEADER)?.trim();
    if (!raw) {
      await next();
      return;
    }

    // Throws UnauthenticatedError if apiKeyAuth has not run — the ordering guard.
    const { orgId } = getApiKey(c);

    // rateLimitByKey may already have verified this token to pick its bucket.
    const cached = c.get("memberTokenVerification");
    const result = cached?.token === raw ? cached.result : await verifySupabaseJwt(raw);
    if (!result.ok) {
      throw new UnauthenticatedError(`Member token invalid: ${result.reason}`);
    }

    const supabaseUserId = result.claims.sub;
    if (!UUID_RE.test(supabaseUserId)) {
      throw new UnauthenticatedError("Member token invalid: malformed subject");
    }

    if (await isAccountDeletionPending(supabaseUserId)) {
      throw new ForbiddenError("Account deletion is pending or completed");
    }

    // Claims are not schema-validated, so a non-string client_id fails closed too.
    const clientId: unknown = result.claims.client_id;
    if (clientId !== undefined && (typeof clientId !== "string" || !(await isOAuthClientBoundToOrg(clientId, orgId)))) {
      throw new ForbiddenError("Member token was issued to a client not registered for this organization");
    }

    const profile = await getMemberProfileForSupabaseUser(supabaseUserId, orgId);
    if (!profile) {
      throw new ForbiddenError("Member is not part of this organization");
    }
    if (!isRole(profile.role)) {
      // Fail closed: a profile row with no (or an unknown) role cannot be scoped to.
      throw new ForbiddenError("Member profile has no role in this organization");
    }
    if (profile.status === "inactive" || profile.status === "rejected") {
      throw new ForbiddenError("This membership is no longer active");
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

/** Admins act for the camp; everyone else acts only for themselves. */
export function isAdminMember(member: MemberContext): boolean {
  return member.role === "admin" || member.role === "super_admin";
}

/** Admin/super_admin with an approved or active profile — may act for the camp. */
export function isActiveAdminMember(member: MemberContext): boolean {
  return isAdminMember(member) && isActiveProfileStatus(member.status ?? "");
}

function assertActiveAdminWhenElevated(member: MemberContext, requested: string | undefined): void {
  if (!isAdminMember(member)) return;
  const elevated = requested === undefined || requested !== member.profileId;
  if (elevated && !isActiveProfileStatus(member.status ?? "")) {
    throw new ForbiddenError("Admin profile is not active");
  }
}

/**
 * Pin a member-scoped filter or target to the acting member (PLA-1195).
 *
 * - Admin / super_admin: `requested` is honoured as given — a foreign member
 *   id, or `undefined` meaning the whole camp.
 * - Everyone else: the result is always their own `profileId`. Omitting the id
 *   scopes to self; naming anyone else is a 403.
 *
 * Handlers pass the caller-supplied id straight through and use the return
 * value as the filter, so the member's own id drives the query rather than an
 * id the caller asserted. Throws 401 when no member token was presented.
 */
export function scopeToMember(c: Context, requested: string): string;
export function scopeToMember(c: Context, requested?: string): string | undefined;
export function scopeToMember(c: Context, requested?: string): string | undefined {
  const member = requireMember(c);
  if (isAdminMember(member)) {
    assertActiveAdminWhenElevated(member, requested);
    return requested;
  }
  if (requested !== undefined && requested !== member.profileId) {
    throw new ForbiddenError("Members may only act on their own records");
  }
  return member.profileId;
}

/**
 * Whether the acting member may see a row that belongs to `ownerId`. Admins
 * see every row in the org; everyone else only their own. Handlers return 404
 * (not 403) on a miss so a foreign row id is indistinguishable from a missing
 * one.
 */
export function canAccessMemberRow(member: MemberContext, ownerId: string | null | undefined): boolean {
  if (ownerId != null && ownerId === member.profileId) return true;
  return isActiveAdminMember(member);
}

/** Literal a caller may pass in place of their own profile id. */
export const ME = "me";

/**
 * Resolve the single member an endpoint acts on from a body, path or query
 * reference (PLA-1195):
 * - `"me"` → the acting member, whatever their role.
 * - omitted → the acting member for a non-admin; a 400 for an admin, because
 *   a target endpoint has no "whole camp" reading.
 * - an id → `scopeToMember` (admins may name anyone, others only themselves).
 *
 * Use this for endpoints that act on one member; `scopeToMember` for list
 * filters, where an admin's omission means "everyone".
 */
export function resolveMemberTarget(c: Context, ref: string | undefined): string {
  if (ref === ME) return requireMember(c).profileId;
  const target = scopeToMember(c, ref);
  if (!target) throw new ValidationError("memberId is required for admin callers");
  return target;
}
