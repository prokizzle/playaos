import { cookies } from "next/headers";
import * as Sentry from "@sentry/nextjs";
import { resolveMemberClaims, isBrcAdmin, isBrcMember, IdentityUnavailableError, isIdentityUnavailable } from "./verify";
import { playaos } from "./client";
import { refreshTokens, OAuthError, type SessionPayload } from "./oauth";
import { cookieOptions, readSessionCookie, sessionCookieWrites, clearSessionCookieWrites } from "./session-codec";

export type { SessionPayload } from "./oauth";

export async function setSessionCookie(payload: SessionPayload): Promise<void> {
  const store = await cookies();
  for (const c of await sessionCookieWrites(payload, store.getAll()))
    store.set(c.name, c.value, { ...cookieOptions, maxAge: c.maxAge });
}
export async function clearSessionCookie(): Promise<void> {
  const store = await cookies();
  for (const c of clearSessionCookieWrites(store.getAll())) store.set(c.name, c.value, { ...cookieOptions, maxAge: 0 });
}
export async function getRawSession(): Promise<SessionPayload | null> {
  return readSessionCookie((await cookies()).getAll());
}
export function isSessionExpired(session: SessionPayload, marginMs = 0): boolean {
  const expiry = Date.parse(session.expiresAt);
  return !Number.isFinite(expiry) || expiry <= Date.now() + marginMs;
}
async function getGuardedSession(predicate: typeof isBrcMember) {
  const session = await getRawSession();
  if (!session || isSessionExpired(session)) return null;
  try {
    const claims = await resolveMemberClaims(session.accessToken);
    if (!predicate(claims)) return null;
    return { claims, session, client: playaos.withMember(session.accessToken) };
  } catch (error) {
    if (isIdentityUnavailable(error) || (error instanceof Error && /env not set/.test(error.message))) throw error;
    Sentry.captureException(error, { tags: { kind: "playaos", op: "session-identity" } });
    return null;
  }
}
export async function getSession() {
  return getGuardedSession(isBrcAdmin);
}
export async function getMemberSession() {
  return getGuardedSession(isBrcMember);
}
export async function refreshSession(refreshToken: string): Promise<SessionPayload | null> {
  try {
    return await refreshTokens(refreshToken);
  } catch (error) {
    Sentry.captureException(error, { tags: { kind: "playaos", op: "session-refresh" } });
    if (error instanceof OAuthError && (error.code === "invalid_grant" || error.status === 401 || error.status === 403)) return null;
    throw new IdentityUnavailableError(error);
  }
}
