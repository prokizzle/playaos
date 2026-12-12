import { type NextRequest, NextResponse } from "next/server";

import { applySessionNoStore, createSupabaseCacheHeaders } from "@playa-os/shared/supabase-cache-headers";
import * as Sentry from "@sentry/nextjs";
import type { EmailOtpType } from "@supabase/supabase-js";

import { sanitizeSessionRelativePath } from "@/lib/session-relative-path";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Server-side confirmation for email links (invite, magic link, recovery).
// The email link carries a single-use token_hash; we exchange it for a
// cookie-backed session via verifyOtp so the token never lands in a URL
// fragment exposed to the client or browser history. On success we forward to
// `next` (an allowlisted session-relative path), defaulting to /accept-invite
// for the admin-invite flow.
const ALLOWED_TYPES = new Set<EmailOtpType>(["invite", "magiclink", "recovery", "email", "signup", "email_change"]);

const INVALID_LINK = "/accept-invite?error=link_invalid";

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type") as EmailOtpType | null;
  const next = sanitizeSessionRelativePath(url.searchParams.get("next")) ?? "/accept-invite";

  // These redirects establish/refresh the auth cookie session, so they must never
  // be cached by an intermediary (a cached Set-Cookie-bearing redirect is a session
  // leak / staleness risk). They also carry the library's cache headers (playa-0i3qp.11.92).
  const cacheHeaders = createSupabaseCacheHeaders();
  const redirect = (path: string) => {
    // Defense in depth (AUTH-01): never redirect off this origin, whatever the sanitizer let through.
    const target = new URL(path, url.origin);
    const safeTarget = target.origin === url.origin ? target : new URL(INVALID_LINK, url.origin);
    return applySessionNoStore(cacheHeaders.applyTo(NextResponse.redirect(safeTarget)));
  };

  if (!tokenHash || !type || !ALLOWED_TYPES.has(type)) {
    return redirect(INVALID_LINK);
  }

  const supabase = await createServerSupabaseClient({ cacheHeaders });
  const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
  if (error) {
    // Expected user/environment error (expired or already-used link). Report at
    // warning level with only derived fields — never the token itself.
    Sentry.captureMessage("auth/confirm: verifyOtp failed", {
      level: "warning",
      tags: { area: "auth", flow: "confirm" },
      extra: { type, errorCode: error.code, errorStatus: error.status },
    });
    return redirect(INVALID_LINK);
  }

  return redirect(next);
}
