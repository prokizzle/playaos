import { dbAdmin } from "@playa-os/db/client";
import { notificationLog, profiles } from "@playa-os/db/schema";
import { and, desc, eq, gt, sql } from "drizzle-orm";

/**
 * Member notification inbox reads (PLA-984).
 *
 * `sendPush` has always persisted to `notification_log` before broadcasting the toast, so the
 * history already exists — a member offline at the moment of delivery simply had no way to
 * reach it. This module is that read path.
 *
 * Recipient matching is `user_ids @> ARRAY[profileId]`, served by the GIN index
 * `idx_notification_log_user_ids` (PLA-978). Every query is additionally scoped by `orgId`:
 * a profile id is org-unique in practice, but the same person has a *different* profile per
 * camp, and scoping by org is the invariant the rest of the codebase holds to.
 *
 * These run under `dbAdmin` because they are server-side reads inside `requireOrgContext`,
 * which has already established the caller. The parallel RLS policy
 * `notification_log_select_recipient` is what protects the *browser's own* Realtime
 * subscription to this table (ADR-061) — the two are independent guards on the same rows.
 */

export interface InboxNotification {
  id: string;
  category: string;
  title: string;
  body: string;
  /** `data.link`, when the sender set one. Used for the deep link on the row. */
  link: string | null;
  createdAt: string;
  /** Derived per request from the caller's `notifications_last_seen_at` high-water mark. */
  unread: boolean;
}

/** Matches notifications addressed to this profile. */
function addressedTo(profileId: string, orgId: string) {
  return and(
    eq(notificationLog.orgId, orgId),
    // @> (contains) rather than && (overlaps): a single-element array makes them equivalent,
    // and @> reads as the intent — "this recipient is among the addressees".
    sql`${notificationLog.userIds} @> ARRAY[${profileId}]::uuid[]`,
  );
}

/**
 * The member's own notifications, newest first.
 *
 * `lastSeenAt` is passed in rather than re-read here so the caller can fetch it once and use it
 * for both the list and the count without a second round trip.
 */
export async function listNotificationsForProfile(opts: {
  orgId: string;
  profileId: string;
  lastSeenAt: string | null;
  limit?: number;
}): Promise<InboxNotification[]> {
  const rows = await dbAdmin
    .select({
      id: notificationLog.id,
      category: notificationLog.category,
      title: notificationLog.title,
      body: notificationLog.body,
      data: notificationLog.data,
      createdAt: notificationLog.createdAt,
    })
    .from(notificationLog)
    .where(addressedTo(opts.profileId, opts.orgId))
    .orderBy(desc(notificationLog.createdAt))
    .limit(opts.limit ?? 100);

  return rows.map((row) => ({
    id: row.id,
    category: row.category,
    title: row.title,
    body: row.body,
    link: extractLink(row.data),
    createdAt: row.createdAt,
    // A null high-water mark means the inbox has never been opened, so everything is unread.
    unread: opts.lastSeenAt === null || row.createdAt > opts.lastSeenAt,
  }));
}

/**
 * `data` is untyped `jsonb`, and the inbox renders this value as a `next/link` href.
 *
 * Only a SAME-SITE ABSOLUTE PATH is accepted. `sendPush`/`broadcastNotification` take an
 * arbitrary `link`, so without this a stored `javascript:…` would be a clickable script URL in
 * the member's inbox, and `https://evil.example` or a protocol-relative `//evil.example` would
 * be an off-site navigation dressed up as a camp notification. Nothing legitimate is lost:
 * every value in `CATEGORY_LINKS` is a `/…` path.
 *
 * Anything else — missing, null, an object, a scheme, a bare relative path — yields no link
 * rather than rendering `href="[object Object]"` or an unsafe URL.
 */
function extractLink(data: unknown): string | null {
  if (typeof data !== "object" || data === null) return null;
  const link = (data as Record<string, unknown>).link;
  if (typeof link !== "string" || link.length === 0) return null;
  // Must start with exactly one "/". A second "/" is protocol-relative (//evil.example), and
  // browsers also treat "/\" that way, so both are rejected.
  if (link[0] !== "/" || link[1] === "/" || link[1] === "\\") return null;
  return link;
}

/** How many of the member's notifications arrived after they last opened the inbox. */
export async function countUnreadNotifications(opts: {
  orgId: string;
  profileId: string;
  lastSeenAt: string | null;
}): Promise<number> {
  const where =
    opts.lastSeenAt === null
      ? addressedTo(opts.profileId, opts.orgId)
      : and(addressedTo(opts.profileId, opts.orgId), gt(notificationLog.createdAt, opts.lastSeenAt));

  const [row] = await dbAdmin.select({ count: sql<number>`count(*)::int` }).from(notificationLog).where(where);
  return row?.count ?? 0;
}

/**
 * Unread count for the nav badge, in a single round trip.
 *
 * The member layout renders on *every* member page, so this deliberately does not compose
 * `getNotificationsLastSeenAt` + `countUnreadNotifications` — that would add two sequential
 * queries to every page load. The high-water mark is read as a scalar subquery instead.
 *
 * The inbox page still uses the two-step form, because it needs the mark itself to derive
 * per-row unread state and would otherwise fetch it twice.
 */
export async function countUnreadNotificationsForNav(opts: { orgId: string; profileId: string }): Promise<number> {
  const rows = await dbAdmin.execute<{ count: number }>(sql`
    SELECT count(*)::int AS count
    FROM notification_log n
    WHERE n.org_id = ${opts.orgId}
      AND n.user_ids @> ARRAY[${opts.profileId}]::uuid[]
      AND n.created_at > coalesce(
        (SELECT p.notifications_last_seen_at FROM profiles p WHERE p.id = ${opts.profileId} AND p.org_id = ${opts.orgId}),
        '-infinity'::timestamptz
      )
  `);
  // A NULL mark must mean "everything unread", which '-infinity' gives us without a second
  // branch. Comparing against NULL instead would make every count silently zero.
  return rows[0]?.count ?? 0;
}

/** The caller's high-water mark, or null if they have never opened the inbox. */
export async function getNotificationsLastSeenAt(opts: { orgId: string; profileId: string }): Promise<string | null> {
  const row = await dbAdmin.query.profiles.findFirst({
    where: and(eq(profiles.id, opts.profileId), eq(profiles.orgId, opts.orgId)),
    columns: { notificationsLastSeenAt: true },
  });
  return row?.notificationsLastSeenAt ?? null;
}

/**
 * Advance the high-water mark to now.
 *
 * `greatest(..., now())` rather than a bare assignment: two tabs opening the inbox, or a
 * retried request, must never move the mark *backwards* and resurrect already-seen
 * notifications as unread.
 */
export async function markNotificationsSeen(opts: { orgId: string; profileId: string }): Promise<void> {
  await dbAdmin
    .update(profiles)
    .set({ notificationsLastSeenAt: sql`greatest(coalesce(${profiles.notificationsLastSeenAt}, now()), now())` })
    .where(and(eq(profiles.id, opts.profileId), eq(profiles.orgId, opts.orgId)));
}
