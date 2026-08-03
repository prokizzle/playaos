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
 * OAuth (PLA-961 / ADR-055 Slice 1) uses the **collapse scope model**: the
 * Supabase OAuth Server can't issue custom `mcp:*` scopes, so a verified
 * personal OAuth token is granted the same `public:write` as a `pk_user_*` key —
 * `WRITE_SCOPES` is unchanged. A read/write split (`mcp:write`) is deferred to a
 * later slice; extend `WRITE_SCOPES` then.
 */

import { type ToolResult, toolError } from "../tool-results.js";

/** Scopes that authorize an account write. A future OAuth slice may add `mcp:write`. */
export const WRITE_SCOPES: readonly string[] = ["public:write"];

/** Per-account writes allowed per {@link ACCOUNT_WRITE_WINDOW_MS}. */
export const ACCOUNT_WRITE_LIMIT = 20;
const ACCOUNT_WRITE_WINDOW_MS = 60_000;
const CLEANUP_THRESHOLD = 10_000;

const REQUIRES_KEY =
  "This tool acts on your account, so it needs authentication. Use a personal API key — send it as `Authorization: Bearer pk_user_...` (create one at https://playaos.app/dashboard/developer) — or sign in through an OAuth connector.";
const REQUIRES_WRITE_SCOPE =
  "Your credentials aren't authorized to write. This tool needs a personal API key or OAuth connector with write access.";
const RATE_LIMITED = "You're writing too fast. Wait a moment and try again.";

export interface ResolvedAccount {
  supabaseUserId: string;
  email: string | null;
}

interface AuthInfoLike {
  scopes?: unknown;
  extra?: { supabaseUserId?: unknown; email?: unknown };
}

/**
 * The context argument the MCP SDK passes to a tool handler as its second
 * parameter (`ServerContext`). SDK v2 moved the verified token from the top
 * level (`extra.authInfo`) down under the HTTP leg (`ctx.http.authInfo`), since
 * a stdio-served request has no bearer token to carry — see ADR-068.
 *
 * Structural rather than an SDK import on purpose: it keeps this guard testable
 * with a plain object literal, and it is the only place in the package that
 * knows where the token lives.
 */
export interface ToolExtra {
  http?: { authInfo?: AuthInfoLike };
}

/** The signed-in account, if the request carried a valid `pk_user_*` key. */
export function resolveAccount(extra: ToolExtra): ResolvedAccount | null {
  const id = extra.http?.authInfo?.extra?.supabaseUserId;
  if (typeof id !== "string") return null;
  const email = extra.http?.authInfo?.extra?.email;
  return { supabaseUserId: id, email: typeof email === "string" ? email : null };
}

function hasWriteScope(extra: ToolExtra): boolean {
  const scopes = extra.http?.authInfo?.scopes;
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
/**
 * The auth-presence + write-scope half of the write guard, WITHOUT consuming a
 * rate-limit slot. Returns the resolved account on success, or a `toolError` on
 * failure. Split out so an org-scoped write guard can require the write scope up
 * front but defer billing until it actually mutates (e.g. after a confirmation
 * step) — a preview must not burn the caller's write budget.
 */
export function requireWriteScope(extra: ToolExtra): ResolvedAccount | ToolResult {
  const account = resolveAccount(extra);
  if (!account) return toolError(REQUIRES_KEY);
  if (!hasWriteScope(extra)) return toolError(REQUIRES_WRITE_SCOPE);
  return account;
}

/**
 * Consume one per-account write slot. Returns a `toolError` when the account is
 * over its window limit, otherwise `null`. Call this immediately before a real
 * mutation (not before a preview), so only actual writes are billed.
 */
export function consumeAccountWriteSlot(supabaseUserId: string): ToolResult | null {
  if (overWriteLimit(supabaseUserId)) return toolError(RATE_LIMITED);
  return null;
}

export async function withAccountWrite(
  extra: ToolExtra,
  handler: (account: ResolvedAccount) => Promise<ToolResult>,
): Promise<ToolResult> {
  const scoped = requireWriteScope(extra);
  if ("content" in scoped) return scoped; // ToolResult error (ResolvedAccount has no `content`)
  const limited = consumeAccountWriteSlot(scoped.supabaseUserId);
  if (limited) return limited;
  return handler(scoped);
}

/**
 * Run `handler` with the resolved account for a READ tool. Requires an account
 * (fails closed with the same REQUIRES_KEY guidance) but — unlike
 * {@link withAccountWrite} — does not demand a write scope or consume the
 * per-account write budget: reading your own data is allowed on a read-only
 * token. The route-level IP rate limit still applies.
 */
export async function withAccount(
  extra: ToolExtra,
  handler: (account: ResolvedAccount) => Promise<ToolResult>,
): Promise<ToolResult> {
  const account = resolveAccount(extra);
  if (!account) return toolError(REQUIRES_KEY);
  return handler(account);
}

/** Test seam: clear the in-memory per-account write buckets between cases. */
export function __resetAccountWriteLimit(): void {
  buckets.clear();
}
