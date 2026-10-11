import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { dbAdmin } from "../client";
import { getMemberInbox, InboxNotificationNotFoundError, markMemberInboxRead } from "../queries/member-inbox";
import { randomUUID } from "node:crypto";

const orgId = randomUUID();
const otherOrg = randomUUID();
const profileId = randomUUID();
const otherProfile = randomUUID();
const oldId = randomUUID();
const newId = randomUUID();
const anotherId = randomUUID();
const wrongRecipientId = randomUUID();
const crossOrgId = randomUUID();
const pendingId = randomUUID();
const failedId = randomUUID();
const emptyId = randomUUID();

function errorChain(error: unknown): string {
  const messages: string[] = [];
  for (let current = error; current instanceof Error; current = current.cause) messages.push(current.message);
  return messages.join(" | ");
}

describe.skipIf(!process.env.DATABASE_URL_RLS)("member inbox actual SQL and receipt isolation", () => {
  beforeAll(async () => {
    for (const id of [orgId, otherOrg]) {
      await dbAdmin.execute(sql`INSERT INTO public.organizations (id, name, slug) VALUES (${id}, 'Inbox test', ${id})`);
    }
    for (const id of [profileId, otherProfile]) {
      await dbAdmin.execute(sql`INSERT INTO public.profiles (id, org_id, email, referral_code, first_name, last_name, role, status)
        VALUES (${id}, ${orgId}, ${`${id}@example.com`}, ${id.slice(0, 12)}, 'Inbox', 'Member', 'member', 'active')`);
    }
    for (const [id, tenant, recipient, status, createdAt] of [
      [oldId, orgId, profileId, "sent", "2026-01-01T00:00:00Z"],
      [newId, orgId, profileId, "sent", "2026-02-01T00:00:00Z"],
      [anotherId, orgId, profileId, "sent", "2026-02-01T00:00:00Z"],
      [wrongRecipientId, orgId, otherProfile, "sent", "2026-02-01T00:00:00Z"],
      [crossOrgId, otherOrg, profileId, "sent", "2026-02-01T00:00:00Z"],
      [pendingId, orgId, profileId, "pending", "2026-02-01T00:00:00Z"],
      [failedId, orgId, profileId, "failed", "2026-02-01T00:00:00Z"],
      [emptyId, orgId, null, "sent", "2026-02-01T00:00:00Z"],
    ] as const) {
      await dbAdmin.execute(sql`INSERT INTO public.notification_log
        (id, org_id, user_ids, category, title, body, data, status, created_at)
        VALUES (${id}, ${tenant}, ${recipient ? sql`ARRAY[${recipient}::uuid]` : sql`'{}'::uuid[]`},
          'camp_announcements', 'Message', 'Text', '{"link":"/member/shifts","sent_by":"private"}'::jsonb,
          ${status}, ${createdAt}::timestamptz)`);
    }
  });
  beforeEach(async () => {
    await dbAdmin.execute(sql`DELETE FROM public.notification_reads WHERE org_id IN (${orgId}, ${otherOrg})`);
    await dbAdmin.execute(sql`UPDATE public.profiles SET notifications_last_seen_at = NULL WHERE org_id = ${orgId}`);
  });
  afterAll(async () => {
    await dbAdmin.execute(sql`DELETE FROM public.notification_log WHERE org_id IN (${orgId}, ${otherOrg})`);
    await dbAdmin.execute(sql`DELETE FROM public.profiles WHERE org_id = ${orgId}`);
    await dbAdmin.execute(sql`DELETE FROM public.organizations WHERE id IN (${orgId}, ${otherOrg})`);
  });

  it("returns only own sent messages, safe metadata, stable pages and whole-inbox counts", async () => {
    const first = await getMemberInbox(orgId, profileId, 1, 0);
    const second = await getMemberInbox(orgId, profileId, 1, 1);
    expect(first).toMatchObject({ total: 3, unreadCount: 3 });
    expect(first.notifications[0].data).toEqual({ link: "/member/shifts" });
    expect(first.notifications[0].id).not.toBe(second.notifications[0].id);
    const all = await getMemberInbox(orgId, profileId, 100);
    expect(all.notifications.map((n) => n.id)).toEqual([...[newId, anotherId].sort().reverse(), oldId]);
    expect(all.notifications.every((n) => n.readAt === null)).toBe(true);
    expect(await getMemberInbox(orgId, profileId, 100, 100)).toEqual({ notifications: [], total: 3, unreadCount: 3 });
  });

  it("marks only explicit IDs, is idempotent, and never advances the whole-inbox timestamp", async () => {
    await markMemberInboxRead(orgId, profileId, [newId, newId.toUpperCase()]);
    const before = await getMemberInbox(orgId, profileId);
    expect(before.unreadCount).toBe(2);
    const timestamp = before.notifications.find((n) => n.id === newId)?.readAt;
    expect(timestamp).toBeTruthy();
    await markMemberInboxRead(orgId, profileId, [newId]);
    const after = await getMemberInbox(orgId, profileId);
    expect(after.notifications.find((n) => n.id === newId)?.readAt).toBe(timestamp);
    expect(after.notifications.find((n) => n.id === anotherId)?.readAt).toBeNull();
    const [profile] = await dbAdmin.execute<{ seen: string | null }>(
      sql`SELECT notifications_last_seen_at AS seen FROM public.profiles WHERE id = ${profileId}`,
    );
    expect(profile.seen).toBeNull();
  });

  it.each([wrongRecipientId, crossOrgId, pendingId, failedId, emptyId, randomUUID()])(
    "rejects mixed valid/invalid batches atomically (%s)",
    async (invalid) => {
      await expect(markMemberInboxRead(orgId, profileId, [oldId, invalid])).rejects.toBeInstanceOf(
        InboxNotificationNotFoundError,
      );
      expect((await getMemberInbox(orgId, profileId)).unreadCount).toBe(3);
    },
  );

  it("leaves messages arriving after the displayed batch unread", async () => {
    const displayed = (await getMemberInbox(orgId, profileId)).notifications.map((n) => n.id);
    const arrivingId = randomUUID();
    try {
      await dbAdmin.execute(sql`INSERT INTO public.notification_log
        (id, org_id, user_ids, category, title, body, status)
        VALUES (${arrivingId}, ${orgId}, ARRAY[${profileId}::uuid], 'camp_announcements', 'New', 'Text', 'sent')`);
      await markMemberInboxRead(orgId, profileId, displayed);
      const inbox = await getMemberInbox(orgId, profileId);
      expect(inbox.unreadCount).toBe(1);
      expect(inbox.notifications.find((n) => n.id === arrivingId)?.readAt).toBeNull();
    } finally {
      await dbAdmin.execute(sql`DELETE FROM public.notification_log WHERE id = ${arrivingId}`);
    }
  });

  it("returns no messages when a profile belongs to another organization", async () => {
    expect(await getMemberInbox(otherOrg, profileId)).toEqual({ notifications: [], total: 0, unreadCount: 0 });
    await expect(markMemberInboxRead(otherOrg, profileId, [crossOrgId])).rejects.toBeInstanceOf(
      InboxNotificationNotFoundError,
    );
  });

  it("respects portal high-water marks without making later messages read", async () => {
    await dbAdmin.execute(
      sql`UPDATE public.profiles SET notifications_last_seen_at = '2026-01-15T00:00:00Z' WHERE id = ${profileId}`,
    );
    const inbox = await getMemberInbox(orgId, profileId);
    expect(inbox.unreadCount).toBe(2);
    expect(inbox.notifications.find((n) => n.id === oldId)?.readAt).toBeTruthy();
  });

  it("does not trust a cross-tenant receipt join", async () => {
    await dbAdmin.execute(sql`INSERT INTO public.notification_reads (org_id, profile_id, notification_id)
      VALUES (${otherOrg}, ${profileId}, ${oldId})`);
    expect((await getMemberInbox(orgId, profileId)).unreadCount).toBe(3);
  });

  it("includes explicit own-role/all broadcasts but excludes admin-only broadcasts", async () => {
    const ids = [randomUUID(), randomUUID(), randomUUID()];
    try {
      for (const [index, audience] of ["member", "all", "admin"].entries()) {
        await dbAdmin.execute(sql`INSERT INTO public.notification_log
          (id, org_id, user_ids, category, title, body, data, status)
          VALUES (${ids[index]}, ${orgId}, '{}'::uuid[], 'camp_announcements', 'Broadcast', 'Text',
            ${JSON.stringify(index === 0 ? { role: audience } : { audience })}::jsonb, 'sent')`);
      }
      const inbox = await getMemberInbox(orgId, profileId);
      expect(inbox.total).toBe(5);
      expect(inbox.notifications.map((n) => n.id)).toEqual(expect.arrayContaining(ids.slice(0, 2)));
      expect(inbox.notifications.map((n) => n.id)).not.toContain(ids[2]);
      await markMemberInboxRead(orgId, profileId, ids.slice(0, 2));
      expect((await getMemberInbox(orgId, profileId)).unreadCount).toBe(3);
      await expect(markMemberInboxRead(orgId, profileId, [ids[2]])).rejects.toBeInstanceOf(
        InboxNotificationNotFoundError,
      );
    } finally {
      await dbAdmin.execute(
        sql`DELETE FROM public.notification_log WHERE id IN (${sql.join(
          ids.map((id) => sql`${id}::uuid`),
          sql`, `,
        )})`,
      );
    }
  });

  it.each(["anon", "authenticated", "rls_client"])("denies direct %s receipt access", async (role) => {
    for (const statement of [
      "SELECT * FROM public.notification_reads",
      "DELETE FROM public.notification_reads",
      "UPDATE public.notification_reads SET read_at = now()",
      "INSERT INTO public.notification_reads DEFAULT VALUES",
    ]) {
      let error: unknown;
      try {
        await dbAdmin.transaction(async (tx) => {
          await tx.execute(sql.raw(`SET LOCAL ROLE ${role}`));
          await tx.execute(sql.raw(statement));
          throw new Error("unexpected success");
        });
      } catch (caught) {
        error = caught;
      }
      expect(errorChain(error)).toContain("permission denied");
    }
  });
});
