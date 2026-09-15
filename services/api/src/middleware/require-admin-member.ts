import { statusCountsAgainstMemberCap } from "@playa-os/db/plan-limits";
import type { Context } from "hono";

import { ForbiddenError } from "../lib/errors";
import { isAdminMember, type MemberContext, requireMember } from "./member-auth";

/**
 * Member token + admin/super_admin role + active-status profile (ADR-087 admin
 * writes on `/api/v1`). Mirrors portal `requireAdminContext` status gate so a
 * deactivated admin JWT cannot reach promoted write routes.
 *
 * Call after `withApiKeyAndMember()` — fails closed on missing token (401) or
 * non-admin / inactive profile (403).
 */
export function requireAdminMember(c: Context): MemberContext {
  const member = requireMember(c);
  if (!isAdminMember(member)) throw new ForbiddenError("Admin role required");
  if (!statusCountsAgainstMemberCap(member.status ?? "")) {
    throw new ForbiddenError("Admin profile is not active");
  }
  return member;
}
