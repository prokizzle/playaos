/**
 * Google admin token health (PLA-1216).
 *
 * ADR-089 Node job: refresh `admin_google_tokens` expiring within 48h and email
 * the token owner when refresh fails or the token is outside the proactive window
 * but still inside the 7-day warning window. Parity scope is admin tokens only;
 * `org_google_connections` is out of scope.
 */

import { dbAdmin } from "@playa-os/db/client";
import { adminGoogleTokens, organizations, profiles } from "@playa-os/db/schema";
import { logError, logWarning } from "@playa-os/portal-infra/errors/logger";
import { orgOrigin } from "@playa-os/shared";
import { addSeconds } from "date-fns";
import { and, asc, eq, gte, isNotNull, lte, sql } from "drizzle-orm";

import { sendEmail } from "../email/client";
import { BroadcastEmail } from "../email/templates/broadcast";
import { refreshAccessToken } from "./config";
import { resolveGoogleTokens, saveAdminGoogleTokens } from "./credentials";
import { GoogleAuthError } from "./errors";

/** Match Waffles / Edge: warn within 7 days; refresh within 48h. */
export const EXPIRY_WINDOW_DAYS = 7;
export const PROACTIVE_REFRESH_HOURS = 48;

export interface GoogleTokenHealthRunOptions {
  deadlineAt?: number;
  now?: Date;
}

export interface GoogleTokenHealthRunStats {
  scanned: number;
  refreshed: number;
  emailsAttempted: number;
  failed: number;
  skippedNoCreds: number;
  /** Rows whose proactive refresh was actually deferred because Google OAuth env is unset. */
  refreshDeferred: number;
  truncated: boolean;
  deadlineHit: boolean;
}

const pastDeadline = (deadlineAt: number | undefined): boolean =>
  typeof deadlineAt === "number" && Date.now() >= deadlineAt;

/**
 * Raised when the job deadline elapses while a per-row side effect (a warning email
 * send, or the vault read inside `resolveGoogleTokens`) is in flight. `Promise.race`
 * rejects the await, but the losing promise keeps running — so the caller must stop
 * the loop rather than start work that outlives the budget.
 */
class EmailDeadlineError extends Error {
  constructor() {
    super("Google token health work exceeded job deadline");
    this.name = "EmailDeadlineError";
  }
}

/**
 * Bound a promise by the job deadline. `resolveGoogleTokens` reads the vault over the
 * DB and takes no signal, so without this a stalled Vault/DB read could run past the
 * registry budget before any provider request is even made. The losing promise is left
 * to settle on its own (there is nothing to abort); we only stop awaiting it.
 */
function withDeadline<T>(promise: Promise<T>, deadlineAt: number | undefined): Promise<T> {
  if (typeof deadlineAt !== "number") return promise;
  const remaining = Math.max(1, deadlineAt - Date.now());
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      const timer = setTimeout(() => reject(new EmailDeadlineError()), remaining);
      promise.finally(() => clearTimeout(timer)).catch(() => undefined);
    }),
  ]);
}

interface ExpiringRow {
  userId: string;
  orgId: string;
  tokenExpiresAt: string;
  credentialsVaultId: string | null;
  accessToken: string;
  refreshToken: string;
  grantedScopes: string[];
  email: string;
  firstName: string | null;
  orgSlug: string;
}

/**
 * Tokens whose expiry falls in [now - 7d, now + 7d].
 * Lower bound stops daily spam for abandoned rows that expired months ago.
 */
async function listExpiringAdminTokens(windowStartIso: string, windowEndIso: string): Promise<ExpiringRow[]> {
  const rows = await dbAdmin
    .select({
      userId: adminGoogleTokens.userId,
      orgId: adminGoogleTokens.orgId,
      tokenExpiresAt: adminGoogleTokens.tokenExpiresAt,
      credentialsVaultId: adminGoogleTokens.credentialsVaultId,
      accessToken: adminGoogleTokens.accessToken,
      refreshToken: adminGoogleTokens.refreshToken,
      grantedScopes: adminGoogleTokens.grantedScopes,
      email: profiles.email,
      firstName: profiles.firstName,
      orgSlug: organizations.slug,
    })
    .from(adminGoogleTokens)
    .innerJoin(profiles, and(eq(profiles.id, adminGoogleTokens.userId), eq(profiles.orgId, adminGoogleTokens.orgId)))
    .innerJoin(organizations, eq(organizations.id, adminGoogleTokens.orgId))
    .where(
      and(
        gte(adminGoogleTokens.tokenExpiresAt, windowStartIso),
        lte(adminGoogleTokens.tokenExpiresAt, windowEndIso),
        isNotNull(profiles.email),
        sql`length(trim(${profiles.email}::text)) > 0`,
      ),
    )
    // Soonest-expiring first so a truncated run doesn't starve the same prefix
    // every day when the eligible set exceeds the 30s budget.
    .orderBy(asc(adminGoogleTokens.tokenExpiresAt), asc(adminGoogleTokens.userId));

  return rows.map((r) => ({
    userId: r.userId,
    orgId: r.orgId,
    tokenExpiresAt: r.tokenExpiresAt,
    credentialsVaultId: r.credentialsVaultId,
    accessToken: r.accessToken ?? "",
    refreshToken: r.refreshToken ?? "",
    grantedScopes: r.grantedScopes ?? [],
    email: String(r.email),
    firstName: r.firstName?.trim() ? r.firstName : null,
    orgSlug: r.orgSlug,
  }));
}

async function sendExpiryWarning(row: ExpiringRow, now: Date, deadlineAt?: number): Promise<void> {
  const expiresAt = new Date(row.tokenExpiresAt);
  const isExpired = expiresAt <= now;
  const daysUntil = Math.ceil((expiresAt.getTime() - now.getTime()) / 86_400_000);
  const urgency = isExpired ? "URGENT" : "Warning";
  const hasCalendarScope = row.grantedScopes.some((scope) => scope.includes("/auth/calendar"));
  const serviceName = hasCalendarScope ? "Google Calendar" : "Google integration";
  const timeMessage = isExpired
    ? "Your token has already expired."
    : `Your token expires in ${daysUntil} day${daysUntil === 1 ? "" : "s"}.`;
  const reauthUrl = `${orgOrigin(row.orgSlug)}/admin/settings/integrations`;
  const firstName = row.firstName ?? "Admin";
  const body = [
    `Hi ${firstName},`,
    "",
    `${timeMessage} ${serviceName} will stop working without a valid token.`,
    "",
    "Please re-authorize your Google account:",
    reauthUrl,
    "",
    `This takes about 30 seconds — just click 'Connect Google' and approve the permissions.`,
  ].join("\n");

  const send = sendEmail({
    to: row.email,
    subject: `[${urgency}] ${serviceName} token ${isExpired ? "expired" : "expiring soon"}`,
    react: BroadcastEmail({
      firstName,
      subject: `${serviceName} Token ${isExpired ? "Expired" : "Expiring Soon"}`,
      body,
    }),
    memberId: row.userId,
    emailType: "broadcast",
    orgId: row.orgId,
  });
  let result: Awaited<typeof send>;
  if (typeof deadlineAt === "number") {
    result = await Promise.race([
      send,
      new Promise<never>((_, reject) => {
        const remaining = Math.max(1, deadlineAt - Date.now());
        const timer = setTimeout(() => reject(new EmailDeadlineError()), remaining);
        // Clear the loser's timer: the race winner would otherwise leave the
        // handle pending for the full remaining budget, keeping the event loop
        // (and the test runner) alive long after the send settled.
        send.finally(() => clearTimeout(timer)).catch(() => undefined);
      }),
    ]);
  } else {
    result = await send;
  }
  if (!result.success) {
    throw new Error(result.error ?? "sendEmail failed");
  }
}

function isValidRefreshResponse(tokens: { access_token?: string; expires_in?: number }): boolean {
  return (
    typeof tokens.access_token === "string" &&
    tokens.access_token.length > 0 &&
    typeof tokens.expires_in === "number" &&
    Number.isFinite(tokens.expires_in) &&
    tokens.expires_in > 0
  );
}

/**
 * Daily Google admin-token health: proactive refresh inside 48h, warning email
 * on failure or for tokens 48h–7d out. Ships unarmed via ADR-089 registry.
 */
export async function runGoogleTokenHealth(opts: GoogleTokenHealthRunOptions = {}): Promise<GoogleTokenHealthRunStats> {
  const stats: GoogleTokenHealthRunStats = {
    scanned: 0,
    refreshed: 0,
    emailsAttempted: 0,
    failed: 0,
    skippedNoCreds: 0,
    refreshDeferred: 0,
    truncated: false,
    deadlineHit: false,
  };

  if (pastDeadline(opts.deadlineAt)) {
    stats.deadlineHit = true;
    stats.truncated = true;
    return stats;
  }

  const now = opts.now ?? new Date();
  const windowStart = new Date(now.getTime() - EXPIRY_WINDOW_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const windowEnd = new Date(now.getTime() + EXPIRY_WINDOW_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const proactiveThreshold = new Date(now.getTime() + PROACTIVE_REFRESH_HOURS * 60 * 60 * 1000);

  const rows = await listExpiringAdminTokens(windowStart, windowEnd);
  stats.scanned = rows.length;

  if (rows.length === 0) return stats;

  const hasGoogleCreds = Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
  if (!hasGoogleCreds) {
    stats.skippedNoCreds = rows.filter((row) => new Date(row.tokenExpiresAt) <= proactiveThreshold).length;
    logWarning("GOOGLE_CLIENT_ID/SECRET unset; cannot refresh admin Google tokens (warnings still send)", {
      action: "runGoogleTokenHealth",
      extra: { scanned: rows.length, skippedNoCreds: stats.skippedNoCreds },
    });
  }

  for (const row of rows) {
    if (pastDeadline(opts.deadlineAt)) {
      stats.deadlineHit = true;
      stats.truncated = true;
      break;
    }

    const expiresAt = new Date(row.tokenExpiresAt);
    const withinProactive = expiresAt <= proactiveThreshold;
    let needsWarning = !withinProactive || !hasGoogleCreds;
    // Count a row once even if both its refresh and its warning email fail, so the
    // registry's partial predicate is not inflated by two operations on one token.
    let rowFailed = false;
    const markRowFailed = () => {
      if (rowFailed) return;
      rowFailed = true;
      stats.failed++;
    };

    // No creds means the refresh cannot be attempted at all — count it as
    // deferred so the run status reflects actual work skipped, not the mere
    // absence of env (a run that only sends warning emails is still a success).
    if (withinProactive && !hasGoogleCreds) {
      stats.refreshDeferred++;
    }

    if (withinProactive && hasGoogleCreds) {
      try {
        const resolved = await withDeadline(
          resolveGoogleTokens({
            credentialsVaultId: row.credentialsVaultId,
            accessToken: row.accessToken,
            refreshToken: row.refreshToken,
            tokenExpiresAt: row.tokenExpiresAt,
            grantedScopes: row.grantedScopes,
          }),
          opts.deadlineAt,
        );
        if (!resolved.refresh_token?.trim()) {
          // No usable refresh token: the due refresh cannot be performed, so the
          // credential stays unrefreshable even if the warning email delivers.
          // Count it as failed so the registry partial predicate (stats.failed)
          // reports the run as partial — same treatment as INVALID_GRANT.
          markRowFailed();
          needsWarning = true;
        } else {
          // Bound Google's fetch to the remaining job budget so a stalled refresh
          // cannot outlive the registry's maxOverrun / route maxDuration.
          const refreshMs = typeof opts.deadlineAt === "number" ? Math.max(1, opts.deadlineAt - Date.now()) : 15_000;
          const tokens = await refreshAccessToken(resolved.refresh_token, {
            signal: AbortSignal.timeout(refreshMs),
          });
          if (!isValidRefreshResponse(tokens)) {
            throw new Error(
              `Invalid token response shape: has_access_token=${!!tokens.access_token}, expires_in=${String(tokens.expires_in)}`,
            );
          }
          // Store Google's expiry as-is; the 5-minute pre-expiry buffer lives on the
          // read side (getValidGoogleAccessToken). Double-buffering here forces churn.
          // Anchor on the run's `now` (not a fresh wall read) so a clock-injected
          // run stays deterministic and expiry math can't drift mid-run.
          const newExpiresAt = addSeconds(now, tokens.expires_in);
          const saved = await withDeadline(
            saveAdminGoogleTokens({
              userId: row.userId,
              orgId: row.orgId,
              accessToken: tokens.access_token,
              refreshToken: tokens.refresh_token ?? "",
              tokenExpiresAt: newExpiresAt.toISOString(),
              grantedScopes: resolved.granted_scopes,
              // Atomic under FOR UPDATE: skip if a reconnect already moved expiry,
              // or if a scope removal changed grantedScopes since our snapshot.
              expectedTokenExpiresAt: row.tokenExpiresAt,
              expectedGrantedScopes: row.grantedScopes,
            }),
            opts.deadlineAt,
          );
          if (saved) stats.refreshed++;
          // If another writer moved the row, treat as handled — no warning email.
          continue;
        }
      } catch (error) {
        if (error instanceof EmailDeadlineError) {
          // The deadline elapsed inside the vault read. Nothing was refreshed and
          // there is no budget left to warn this row, so stop the run.
          stats.deadlineHit = true;
          stats.truncated = true;
          break;
        }
        // Count refresh failures even when the warning email succeeds — otherwise
        // INVALID_GRANT + delivered email records as success while the credential
        // remains unusable (registry partial predicate keys on stats.failed).
        markRowFailed();
        needsWarning = true;
        const isInvalidGrant = error instanceof GoogleAuthError && error.code === "INVALID_GRANT";
        logWarning(`Proactive Google token refresh failed for ${row.email}`, {
          action: "runGoogleTokenHealth.refresh",
          extra: { userId: row.userId, code: isInvalidGrant ? "INVALID_GRANT" : "REFRESH_FAILED" },
        });
      }
    }

    if (!needsWarning) continue;

    // A failed refresh can consume the remaining budget (its AbortSignal fires at
    // deadlineAt) — re-check before starting another provider side effect rather
    // than relying on the send's own 1ms race to fail it.
    if (pastDeadline(opts.deadlineAt)) {
      stats.deadlineHit = true;
      stats.truncated = true;
      break;
    }

    try {
      stats.emailsAttempted++;
      await sendExpiryWarning(row, now, opts.deadlineAt);
    } catch (error) {
      markRowFailed();
      if (error instanceof EmailDeadlineError) {
        // The send lost its race with the deadline. It may still resolve in the background,
        // so stop starting more sends: mark the run truncated instead of letting the loop
        // begin another send that cannot finish inside the budget.
        stats.deadlineHit = true;
        stats.truncated = true;
        break;
      }
      logError(error, {
        action: "runGoogleTokenHealth.warn",
        extra: { userId: row.userId, email: row.email },
      });
    }
  }

  return stats;
}
