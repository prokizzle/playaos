// Helpers for the mobile backend under /api/app/v1. A native app cannot hold the org API key, so it
// sends the member's own access token as a Bearer token and this server makes the PlayaOS call.
import "server-only";

import { type MemberCheck, verifyMember } from "./member";

const NO_STORE = { "Cache-Control": "no-store" } as const;

export function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: NO_STORE });
}

export function bearerToken(request: Request): string | null {
  const match = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "");
  return match?.[1] ?? null;
}

type VerifiedMember = Extract<MemberCheck, { status: "ok" }>;

/** Runs `handler` for a verified member of this camp, or answers with the matching error. */
export async function withVerifiedMember(
  request: Request,
  handler: (member: VerifiedMember) => Promise<Response>,
): Promise<Response> {
  const token = bearerToken(request);
  if (!token) return json({ error: "unauthorized" }, 401);
  const check = await verifyMember(token);
  switch (check.status) {
    case "ok":
      return handler(check);
    case "signed-out":
      return json({ error: "unauthorized" }, 401);
    case "forbidden":
      return json({ error: "forbidden", reason: check.reason }, 403);
    case "unconfigured":
      return json({ error: "not_configured" }, 503);
    default:
      return json({ error: "unavailable", message: check.message }, 503);
  }
}
