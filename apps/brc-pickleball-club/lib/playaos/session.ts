// lib/playaos/session.ts
// Server-only helpers for the playaos_session HttpOnly cookie.
// Cookie holds { idToken, refreshToken, expiresAt } as JSON, opaque to the browser.

import { cookies } from "next/headers";
import * as Sentry from "@sentry/nextjs";
import {
  verifyIdToken,
  isBrcAdmin,
  isBrcMember,
  type SessionClaims,
} from "./verify";
import { getActiveClientCredentials } from "./oauth-client.server";

export const SESSION_COOKIE = "playaos_session";

// Cookie lifetime > refreshToken lifetime; expiry of the inner idToken is the
// source of truth for "should we refresh?".
const COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days

export type SessionPayload = {
  idToken: string;
  // Optional — type=public OAuth clients (PKCE-only) don't issue refresh
  // tokens. On expiry, those sessions force a fresh /sign-in roundtrip.
  refreshToken?: string;
  expiresAt: string; // ISO timestamp
};

export async function setSessionCookie(payload: SessionPayload): Promise<void> {
  const store = await cookies();
  store.set(SESSION_COOKIE, JSON.stringify(payload), {
    httpOnly: true,
    // Secure cookies are rejected by browsers on http://localhost; only flip
    // it on in prod (Vercel deploys are always https).
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: COOKIE_MAX_AGE_SECONDS,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const store = await cookies();
  store.delete(SESSION_COOKIE);
}

export async function getRawSession(): Promise<SessionPayload | null> {
  const store = await cookies();
  const raw = store.get(SESSION_COOKIE)?.value;
  if (!raw) return null;
  // RequestCookies already decodes the cookie value, so `raw` is normally plain
  // JSON. Guard against any extra percent-encoding (e.g. a manually rebuilt
  // Cookie header upstream) by falling back to a decode-then-parse retry.
  const tryParse = (s: string): Partial<SessionPayload> | null => {
    try {
      return JSON.parse(s) as Partial<SessionPayload>;
    } catch {
      return null;
    }
  };
  let parsed = tryParse(raw);
  if (!parsed && raw.includes("%")) {
    try {
      parsed = tryParse(decodeURIComponent(raw));
    } catch {
      parsed = null;
    }
  }
  if (!parsed) return null;
  // refreshToken is optional (public clients omit it); only idToken + expiresAt are required.
  if (!parsed.idToken || !parsed.expiresAt) return null;
  return parsed as SessionPayload;
}

export function isSessionExpired(session: SessionPayload): boolean {
  const t = Date.parse(session.expiresAt);
  return Number.isNaN(t) || t <= Date.now();
}

// Shared body for getSession / getMemberSession. Reads + verifies the cookie
// idToken, then gates on the supplied predicate (isBrcAdmin or isBrcMember).
// Defense-in-depth: middleware verified already, but server components/actions
// should re-verify before rendering PII or mutating.
async function getGuardedSession(
  predicate: (claims: SessionClaims) => boolean,
): Promise<{ claims: SessionClaims; session: SessionPayload } | null> {
  const session = await getRawSession();
  if (!session) return null;
  try {
    const claims = await verifyIdToken(session.idToken);
    if (!predicate(claims)) return null;
    return { claims, session };
  } catch (err) {
    // Let env-misconfig errors (e.g. PLAYAOS_ORG_ID not set in the predicate)
    // propagate so the deploy fails loudly instead of silently redirect-
    // looping every user to /sign-in. Verify-failures / JWKS network
    // blips still return null and bounce to sign-in as before — but with
    // a Sentry signal so a sustained outage doesn't go unnoticed.
    if (err instanceof Error && /env not set/i.test(err.message)) {
      throw err;
    }
    Sentry.captureException(err, {
      level: "warning",
      tags: { kind: "playaos", op: "get-session-verify" },
    });
    return null;
  }
}

// Admin-gated session for /admin server components/actions.
export async function getSession(): Promise<
  { claims: SessionClaims; session: SessionPayload } | null
> {
  return getGuardedSession(isBrcAdmin);
}

// Member-gated session for /member server components/actions. Same shape as
// getSession but admits any BRC member (members + admins + super_admins).
export async function getMemberSession(): Promise<
  { claims: SessionClaims; session: SessionPayload } | null
> {
  return getGuardedSession(isBrcMember);
}

/**
 * Swaps a refreshToken for a fresh SessionPayload via the IdP's refresh endpoint.
 * Requires PLAYAOS_CLIENT_SECRET (confidential client). Returns null on failure
 * (expired/revoked token, network error, misconfig).
 */
export async function refreshSession(
  refreshToken: string,
): Promise<SessionPayload | null> {
  const { mode, clientId, clientSecret } = getActiveClientCredentials();
  // Refresh is a confidential-only operation — public/PKCE clients never get a
  // refresh token. Bail quietly (not a misconfig) so we don't raise a spurious
  // "missing env" alarm if a stale confidential-era cookie reaches public mode.
  if (mode !== "confidential") return null;
  if (!clientSecret || !clientId) {
    Sentry.captureMessage("playaos refresh: missing confidential client env", {
      level: "error",
      tags: { kind: "playaos", op: "refresh-config" },
    });
    return null;
  }

  const AUTH_BASE =
    process.env.NEXT_PUBLIC_PLAYAOS_AUTH_BASE_URL ?? "https://auth.playaos.app";

  try {
    const res = await fetch(`${AUTH_BASE}/api/auth/v1/refresh`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        refresh_token: refreshToken,
        client_id: clientId,
        client_secret: clientSecret,
      }),
      cache: "no-store",
    });

    if (!res.ok) {
      // 400/401/403 = routine token expiry or revocation.
      const isRoutine =
        res.status === 400 || res.status === 401 || res.status === 403;
      if (!isRoutine) {
        Sentry.captureMessage(`playaos refresh failed: ${res.status}`, {
          level: "warning",
          tags: {
            kind: "playaos",
            op: "refresh-call",
            status: String(res.status),
          },
        });
      }
      return null;
    }

    const json = (await res.json()) as Partial<SessionPayload>;
    // This is the confidential-client (PLAYAOS_CLIENT_SECRET) refresh path, which
    // always rotates and returns a new refreshToken. A response missing it is
    // malformed for this client type, so require it here even though
    // SessionPayload.refreshToken is optional for public/PKCE clients elsewhere.
    if (!json.idToken || !json.refreshToken || !json.expiresAt) {
      Sentry.captureMessage("playaos refresh returned malformed payload", {
        level: "warning",
        tags: { kind: "playaos", op: "refresh-call-shape" },
      });
      return null;
    }

    return {
      idToken: json.idToken,
      refreshToken: json.refreshToken,
      expiresAt: json.expiresAt,
    };
  } catch (err) {
    Sentry.captureException(err, {
      level: "warning",
      tags: { kind: "playaos", op: "refresh-call-network" },
    });
    return null;
  }
}
