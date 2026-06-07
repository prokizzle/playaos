import { db } from "@playa-os/db/client";
import { campKeys } from "@playa-os/db/schema";
import { and, eq, isNull } from "drizzle-orm";

import { AuthorizeClient } from "./authorize-client";

interface PageProps {
  searchParams: Promise<{ camp_key?: string; origin?: string }>;
}

const AUTH_ORIGIN = process.env.NEXT_PUBLIC_AUTH_URL ?? "https://auth.playaos.app";

/**
 * Embed authorize popup page.
 *
 * GET /embed/authorize?camp_key=pk_live_xxx&origin=https://camp-site.org
 *
 * This is the popup that the embed SDK opens. It:
 * 1. Auto-attempts JWT issuance (user may already have a Supabase session)
 * 2. Falls through to the login form if no session
 * 3. PostMessages the embed JWT to the opener on success
 *
 * Origin validation: checked against the camp key's allowed_embed_origins
 * allowlist. Tokens are only postMessage'd to explicitly configured origins.
 */
export default async function EmbedAuthorizePage({ searchParams }: PageProps) {
  const params = await searchParams;
  const campKey = params.camp_key;
  const origin = params.origin;

  if (!campKey?.startsWith("pk_live_")) {
    return (
      <div style={{ padding: "2rem", textAlign: "center" }}>
        <p>Missing or invalid camp_key parameter.</p>
      </div>
    );
  }

  if (!origin?.startsWith("https://") && !origin?.startsWith("http://localhost")) {
    return (
      <div style={{ padding: "2rem", textAlign: "center" }}>
        <p>Missing or invalid origin parameter.</p>
      </div>
    );
  }

  // Resolve the camp key and validate origin against allowlist
  const keyRow = await db.query.campKeys.findFirst({
    where: and(eq(campKeys.key, campKey), isNull(campKeys.revokedAt)),
    columns: { orgId: true, allowedEmbedOrigins: true },
  });

  if (!keyRow) {
    return (
      <div style={{ padding: "2rem", textAlign: "center" }}>
        <p>Unknown or revoked camp key.</p>
      </div>
    );
  }

  // Normalize origin to prevent prefix-bypass attacks
  let normalizedOrigin: string;
  try {
    normalizedOrigin = new URL(origin).origin;
  } catch {
    return (
      <div style={{ padding: "2rem", textAlign: "center" }}>
        <p>Invalid origin parameter.</p>
      </div>
    );
  }

  // Origin allowlist is mandatory — the camp must have at least one
  // configured allowed origin before embed OAuth works.
  if (!keyRow.allowedEmbedOrigins || keyRow.allowedEmbedOrigins.length === 0) {
    return (
      <div style={{ padding: "2rem", textAlign: "center" }}>
        <p>Embed origins not configured for this camp. Contact your camp admin.</p>
      </div>
    );
  }

  const allowed = keyRow.allowedEmbedOrigins.some((o) => {
    // Exact match: https://example.com
    if (normalizedOrigin === o) return true;
    // Subdomain wildcard: *.example.com → any subdomain
    if (o.startsWith("*.") && normalizedOrigin.endsWith(o.slice(1))) return true;
    // Path wildcard: https://example.com/* → any path
    if (o.endsWith("/*") && normalizedOrigin.startsWith(o.slice(0, -2))) return true;
    return false;
  });
  if (!allowed) {
    return (
      <div style={{ padding: "2rem", textAlign: "center" }}>
        <p>Origin not in allowed embed origins for this camp key.</p>
      </div>
    );
  }

  return (
    <AuthorizeClient
      campKey={campKey}
      origin={normalizedOrigin}
      signInHref={`${AUTH_ORIGIN}/login`}
      signUpHref={`${AUTH_ORIGIN}/sign-up`}
      ssoCallbackPath="/supabase-sso-callback"
    />
  );
}
