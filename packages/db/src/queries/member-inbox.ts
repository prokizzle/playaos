import { sql } from "drizzle-orm";

import { dbAdmin } from "../client";

export interface MemberInboxNotification {
  id: string;
  category: string;
  title: string;
  body: string;
  data: { link: string } | null;
  sentAt: string | null;
  createdAt: string;
  readAt: string | null;
}

/** Shared recipient/tenant/status guard for list, count and acknowledgement. */
function inboxWhere(orgId: string, profileId: string) {
  return sql`n.org_id = ${orgId}::uuid AND p.org_id = ${orgId}::uuid
    AND p.id = ${profileId}::uuid AND n.status = 'sent'
    AND (n.user_ids @> ARRAY[p.id]::uuid[] OR (
      n.user_ids = '{}'::uuid[] AND coalesce(n.data->>'audience', n.data->>'role') IN
        ('all', CASE WHEN p.role = 'super_admin' THEN 'admin' ELSE p.role::text END)
    ))`;
}

const readAt = sql`coalesce(r.read_at,
  CASE WHEN n.created_at <= p.notifications_last_seen_at THEN p.notifications_last_seen_at END)`;

export async function getMemberInbox(orgId: string, profileId: string, limit = 50, offset = 0) {
  const where = inboxWhere(orgId, profileId);
  const join = sql`FROM public.notification_log n
    JOIN public.profiles p ON p.org_id = n.org_id AND p.id = ${profileId}::uuid
    LEFT JOIN public.notification_reads r ON r.org_id = n.org_id
      AND r.profile_id = p.id AND r.notification_id = n.id`;
  // One statement keeps the page, total and unread count on the same database snapshot.
  const [result] = await dbAdmin.execute<{
    notifications: MemberInboxNotification[];
    total: number;
    unreadCount: number;
  }>(sql`WITH visible AS (
      SELECT n.id, n.category, n.title, n.body,
        CASE WHEN jsonb_typeof(n.data->'link') = 'string'
          THEN jsonb_build_object('link', n.data->>'link') ELSE NULL END AS data,
        n.sent_at AS "sentAt", n.created_at AS "createdAt", ${readAt} AS "readAt"
      ${join} WHERE ${where}
    ), page AS (SELECT * FROM visible ORDER BY "createdAt" DESC, id DESC LIMIT ${limit} OFFSET ${offset})
    SELECT coalesce((SELECT jsonb_agg(page ORDER BY "createdAt" DESC, id DESC) FROM page), '[]'::jsonb) AS notifications,
      (SELECT count(*)::int FROM visible) AS total,
      (SELECT count(*)::int FROM visible WHERE "readAt" IS NULL) AS "unreadCount"`);
  if (!result) throw new Error("Missing inbox query result");
  return {
    ...result,
    notifications: result.notifications.map((notification) => {
      const link = notification.data?.link;
      const safeLink = typeof link === "string" && link[0] === "/" && link[1] !== "/" && link[1] !== "\\";
      return { ...notification, data: safeLink ? { link } : null };
    }),
  };
}

export class InboxNotificationNotFoundError extends Error {
  constructor() {
    super("One or more inbox notifications were not found");
    this.name = "InboxNotificationNotFoundError";
  }
}

/** Atomic all-or-nothing acknowledgement. Never accept another recipient, even for admins. */
export async function markMemberInboxRead(orgId: string, profileId: string, notificationIds: string[]) {
  const ids = [...new Set(notificationIds.map((id) => id.toLowerCase()))];
  if (ids.length === 0) return;
  const idList = sql.join(
    ids.map((id) => sql`${id}::uuid`),
    sql`, `,
  );
  await dbAdmin.transaction(async (tx) => {
    const eligible = await tx.execute<{ id: string }>(sql`SELECT n.id
      FROM public.notification_log n JOIN public.profiles p ON p.org_id = n.org_id
      WHERE ${inboxWhere(orgId, profileId)} AND n.id IN (${idList}) FOR SHARE OF n, p`);
    if (eligible.length !== ids.length) throw new InboxNotificationNotFoundError();
    await tx.execute(sql`INSERT INTO public.notification_reads (org_id, profile_id, notification_id)
      SELECT ${orgId}::uuid, ${profileId}::uuid, n.id FROM public.notification_log n
      JOIN public.profiles p ON p.org_id = n.org_id
      WHERE ${inboxWhere(orgId, profileId)} AND n.id IN (${idList})
      ON CONFLICT (org_id, profile_id, notification_id) DO NOTHING`);
  });
}
