import { dbAdmin } from "@playa-os/db/client";
import { campSettings } from "@playa-os/db/schema";
import { and, eq } from "drizzle-orm";

import { randomBytes } from "node:crypto";

/**
 * camp_settings key under which a per-org calendar feed token is stored. This is the
 * camp important-dates feed; per-interviewer booking feeds use the separate server-only
 * `profile_calendar_feed_tokens` table (UUID tokens, see scheduling/calendar-feed.ts).
 */
const FEED_TOKEN_KEY = "calendar_feed_token";
const FEED_TOKEN_PREFIX = "cal_";
/** Full token shape: cal_ + 32 hex chars (see generateFeedToken). */
const FEED_TOKEN_RE = /^cal_[0-9a-f]{32}$/;

/** Generate a random, URL-safe calendar feed token: cal_ + 32 hex chars. */
function generateFeedToken(): string {
  return `${FEED_TOKEN_PREFIX}${randomBytes(16).toString("hex")}`;
}

/**
 * Return the org's calendar feed token, creating one on first use. Race-safe: the
 * insert is authoritative via RETURNING — if it wins, its value is returned; if a
 * concurrent create won the (org_id, key) insert, the committed winner is read. Never
 * returns a token that isn't persisted.
 */
export async function getOrCreateCalendarFeedToken(orgId: string): Promise<string> {
  const existing = await dbAdmin.query.campSettings.findFirst({
    columns: { value: true },
    where: and(eq(campSettings.orgId, orgId), eq(campSettings.key, FEED_TOKEN_KEY)),
  });
  if (existing) return existing.value;

  const token = generateFeedToken();
  const inserted = await dbAdmin
    .insert(campSettings)
    .values({ orgId, key: FEED_TOKEN_KEY, value: token })
    .onConflictDoNothing()
    .returning({ value: campSettings.value });
  if (inserted[0]) return inserted[0].value;

  // Our insert was skipped — a concurrent create won. Read the committed winner.
  const row = await dbAdmin.query.campSettings.findFirst({
    columns: { value: true },
    where: and(eq(campSettings.orgId, orgId), eq(campSettings.key, FEED_TOKEN_KEY)),
  });
  if (!row) throw new Error("calendar feed token missing after insert conflict");
  return row.value;
}

/**
 * Replace the org's calendar feed token with a fresh one. This immediately revokes
 * the old feed URL (the old token no longer resolves). Returns the new token.
 */
export async function regenerateCalendarFeedToken(orgId: string): Promise<string> {
  const token = generateFeedToken();
  await dbAdmin
    .insert(campSettings)
    .values({ orgId, key: FEED_TOKEN_KEY, value: token })
    .onConflictDoUpdate({ target: [campSettings.orgId, campSettings.key], set: { value: token } });
  return token;
}

/**
 * Resolve a calendar feed token to its org id. Used by the public, session-less
 * feed route, so it queries via dbAdmin (RLS bypass). Returns null for an unknown
 * or malformed token.
 */
export async function resolveCalendarFeedToken(token: string): Promise<string | null> {
  // Validate the full shape before any DB work — this is a public endpoint.
  if (!FEED_TOKEN_RE.test(token)) return null;
  const row = await dbAdmin.query.campSettings.findFirst({
    columns: { orgId: true },
    where: and(eq(campSettings.key, FEED_TOKEN_KEY), eq(campSettings.value, token)),
  });
  return row?.orgId ?? null;
}
