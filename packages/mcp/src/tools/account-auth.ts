/**
 * Shared auth guard for the authenticated public MCP write tools (`public-write.ts`).
 *
 * Every write tool acts AS a gift-layer account. Rather than each tool
 * re-implementing "resolve the account, bail if missing" (easy to forget, and
 * it gated on `supabaseUserId` presence ONLY — never on scope), they all funnel
 * through `withAccountWrite`, which fails closed and enforces, in one place:
 *
 *   1. an account is present on `authInfo.extra.supabaseUserId`;
 *   2. `authInfo.scopes` carries the write scope (a read-only token is rejected
 *      by EVERY write tool — mirrors `packages/mcp/src/auth.ts` `withScope`);
 *   3. a per-account write rate limit (the route-level `checkMcpRateLimit` is
 *      IP-keyed, so one account behind a shared NAT — or many accounts on one
 *      IP — isn't individually bounded).
 *
 * Forward-compat: when the OAuth resource-server slice (PLA-961) lands, the
 * access token will carry `mcp:write`; add it to `WRITE_SCOPES` then. Today the
 * `/mcp` route issues `public:write` for a verified `pk_user_*` key.
 */

import { type ToolResult, toolError } from "../tool-results.js";

/** Scopes that authorize an account write. Extended by the OAuth slice (`mcp:write`). */
export const WRITE_SCOPES: readonly string[] = ["public:write"];

/** Per-account writes allowed per {@link ACCOUNT_WRITE_WINDOW_MS}. */
export const ACCOUNT_WRITE_LIMIT = 20;
const ACCOUNT_WRITE_WINDOW_MS = 60_000;
const CLEANUP_THRESHOLD = 10_000;

const REQUIRES_KEY =
  "This tool acts on your account and requires a personal API key. Send it as `Authorization: Bearer pk_user_...` (create one at https://playaos.app/dashboard/developer).";
const REQUIRES_WRITE_SCOPE = "Your API key is not authorized to write. This tool needs a key with write access.";
const RATE_LIMITED = "You're writing too fast. Wait a moment and try again.";

export interface ResolvedAccount {
  supabaseUserId: string;
  email: string | null;
}

interface AuthInfoLike {
  scopes?: unknown;
  extra?: { supabaseUserId?: unknown; email?: unknown };
}

/** The `extra` argument the MCP SDK passes to a tool handler. */
export interface ToolExtra {
  authInfo?: AuthInfoLike;
}

/** The signed-in account, if the request carried a valid `pk_user_*` key. */
export function resolveAccount(extra: ToolExtra): ResolvedAccount | null {
  const id = extra.authInfo?.extra?.supabaseUserId;
  if (typeof id !== "string") return null;
  const email = extra.authInfo?.extra?.email;
  return { supabaseUserId: id, email: typeof email === "string" ? email : null };
}

function hasWriteScope(extra: ToolExtra): boolean {
  const scopes = extra.authInfo?.scopes;
  if (!Array.isArray(scopes)) return false;
  return scopes.some((s) => WRITE_SCOPES.includes(s));
}

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();

/** Consume one write slot for the account; `true` if over the window limit. */
function overWriteLimit(supabaseUserId: string): boolean {
  const now = Date.now();
  let bucket = buckets.get(supabaseUserId);
  if (!bucket || now >= bucket.resetAt) {
    bucket = { count: 0, resetAt: now + ACCOUNT_WRITE_WINDOW_MS };
    buckets.set(supabaseUserId, bucket);
  }
  bucket.count += 1;

  if (buckets.size > CLEANUP_THRESHOLD) {
    for (const [key, b] of buckets) {
      if (now >= b.resetAt) buckets.delete(key);
    }
  }

  return bucket.count > ACCOUNT_WRITE_LIMIT;
}

/**
 * Run `handler` with the resolved account only if the request is authenticated,
 * carries a write scope, and is under the per-account write rate limit.
 * Otherwise returns a `toolError` and never touches `handler` — the guard can't
 * be forgotten by a new write tool. Unauthorized/unscoped calls do NOT consume
 * the rate-limit budget (they're rejected before the account is billed).
 */
export async function withAccountWrite(
  extra: ToolExtra,
  handler: (account: ResolvedAccount) => Promise<ToolResult>,
): Promise<ToolResult> {
  const account = resolveAccount(extra);
  if (!account) return toolError(REQUIRES_KEY);
  if (!hasWriteScope(extra)) return toolError(REQUIRES_WRITE_SCOPE);
  if (overWriteLimit(account.supabaseUserId)) return toolError(RATE_LIMITED);
  return handler(account);
}

/** Test seam: clear the in-memory per-account write buckets between cases. */
export function __resetAccountWriteLimit(): void {
  buckets.clear();
}
