import { AuthError, ForbiddenError } from "@/lib/errors/errors";

import { getPlayaos } from "./client";
import { getMemberToken } from "./token";

/** Resolve request credentials before choosing a backend; never fall back to an org-only client. */
export async function requirePlayaosMember() {
  const token = await getMemberToken();
  if (!token) throw new AuthError();
  const domains = getPlayaos(token);
  const member = await domains.session.getCurrentMember();
  if (!member) throw new AuthError();
  return { domains, member };
}

export async function requirePlayaosAdmin() {
  const { domains, member } = await requirePlayaosMember();
  if (member.role !== "admin" && member.role !== "super_admin") throw new ForbiddenError("Admin access required");
  return domains;
}

/**
 * Mobile API routes (`/api/member/*`) authenticate with `Authorization: Bearer`.
 * Under `PLAYAOS_BACKEND=playaos` that bearer is the PlayaOS member token, so the
 * member is resolved by PlayaOS `GET /members/me` instead of legacy Supabase Auth.
 * Returns null when the header is missing or PlayaOS does not recognise the token.
 */
export async function getPlayaosBearerMember(request: Request) {
  const header = request.headers.get("authorization");
  const token = header?.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : "";
  if (!token) return null;
  const domains = getPlayaos(token);
  const member = await domains.session.getCurrentMember();
  return member ? { domains, member } : null;
}
