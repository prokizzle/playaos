import { getAllowedEmbedOrigins } from "@playa-os/portal-infra/embed";
import { isAllowedEmbedOrigin } from "@playa-os/shared/embed";
import type { Context } from "hono";

// First-party tooling that calls this API cross-origin (platform, portal, auth,
// Vercel previews, local dev). These reflect on ANY route.
const ALLOWED_ORIGINS = ["https://playaos.app", "https://app.playaos.app", "https://auth.playaos.app"];

/**
 * Vercel preview deploys are served at `<project>-<hash>-<team>.vercel.app`. The team part comes
 * from `PLAYAOS_PREVIEW_HOST_SUFFIX` (for example `-myteam.vercel.app`) so the account name is not
 * hardcoded. Unset or malformed = no preview origin is trusted. The shape check stops a value such
 * as `.vercel.app` from trusting every Vercel deployment on the internet.
 */
const PREVIEW_HOST_SUFFIX_PATTERN = /^-[a-z0-9][a-z0-9-]*\.vercel\.app$/;

function previewHostSuffix(): string | null {
  const suffix = process.env.PLAYAOS_PREVIEW_HOST_SUFFIX?.trim().toLowerCase();
  if (!suffix || !PREVIEW_HOST_SUFFIX_PATTERN.test(suffix)) return null;
  return suffix;
}

/** Path prefix for the public embed API — the only surface gated by per-camp-key origins. */
const EMBED_PATH_PREFIX = "/api/embed/v1/";

/**
 * First-party suffix/exact allowlist (unchanged pre-PLA-934 behavior). `origin` is the
 * normalized form from `new URL(origin).origin`.
 */
function isInternalOrigin(origin: string): boolean {
  if (ALLOWED_ORIGINS.includes(origin)) return true;
  let hostname: string;
  try {
    hostname = new URL(origin).hostname;
  } catch {
    return false;
  }
  if (hostname.endsWith(".playaos.app")) return true;
  const previewSuffix = previewHostSuffix();
  if (previewSuffix && hostname.endsWith(previewSuffix)) return true;
  if (hostname === "localhost" || hostname === "127.0.0.1") return true;
  return false;
}

/**
 * CORS origin decision for the API (PLA-934). Returns the echoed origin to allow, or
 * `null` to block (no `Access-Control-Allow-Origin` header emitted).
 *
 * - Missing Origin (non-browser / same-origin) → `null`. Never `"*"`: that is incompatible
 *   with `credentials: true` and is a wildcard we never want on this surface.
 * - First-party tooling origin (`*.playaos.app` / preview / localhost) → reflect, any route.
 * - Public embed route (`/api/embed/v1/*`) → reflect only when the request's camp key
 *   (`?camp_key=` query — the only key location present on the CORS `OPTIONS` preflight,
 *   which never carries custom headers like `X-Camp-Key`) lists this origin in its
 *   `camp_keys.allowed_embed_origins`. Uses the shared matcher (`@playa-os/shared/embed`)
 *   so it cannot drift from the auth popup gate. This is defense-in-depth — server-side
 *   authz (`resolveCampKey` + `authenticateEmbed*`) remains the primary control.
 * - Anything else → `null`.
 *
 * Unknown key, revoked key, unconfigured allowlist, and an unlisted origin all return the
 * same `null` — the CORS layer cannot be used to probe key validity.
 */
export async function resolveCorsOrigin(origin: string | undefined, c: Context): Promise<string | null> {
  if (!origin) return null;

  let normalized: string;
  try {
    normalized = new URL(origin).origin;
  } catch {
    return null;
  }

  if (isInternalOrigin(normalized)) return normalized;

  if (c.req.path.startsWith(EMBED_PATH_PREFIX)) {
    const rawKey = c.req.query("camp_key");
    if (!rawKey) return null;
    // The CORS decision must use the SAME key the route authenticates with. If a request carries
    // both `?camp_key=` (used here, and the only key visible on the preflight) and an `X-Camp-Key`
    // header (used by the route auth) that disagree, block — otherwise a caller could borrow key A's
    // allowed-origin CORS pass while reading key B's data under the header. (No header on preflight.)
    const headerKey = c.req.header("x-camp-key");
    if (headerKey && headerKey !== rawKey) return null;
    const allowlist = await getAllowedEmbedOrigins(rawKey);
    if (!allowlist || allowlist.length === 0) return null;
    return isAllowedEmbedOrigin(normalized, allowlist) ? normalized : null;
  }

  return null;
}
