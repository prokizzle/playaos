"use server";

import { and, desc, eq, isNull } from "drizzle-orm";

import { EVENTS, track } from "@/lib/analytics";
import { requireAdminContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import { db } from "@/lib/drizzle";
import { checkinLog, profiles } from "@/lib/drizzle/schema/schema";
import { withErrorHandling } from "@/lib/errors/handler";

import type { CheckinHistoryEntry, CheckinType, PresenceMember } from "./types";

export async function getPresenceList(): Promise<PresenceMember[]> {
  const { orgId } = await requireAdminContext();

  const data = await db
    .select({
      id: checkinLog.id,
      userId: checkinLog.userId,
      type: checkinLog.type,
      checkedInAt: checkinLog.checkedInAt,
      notes: checkinLog.notes,
      profileName: profiles.name,
      profileEmail: profiles.email,
    })
    .from(checkinLog)
    .leftJoin(profiles, eq(checkinLog.userId, profiles.id))
    .where(and(isNull(checkinLog.checkedOutAt), eq(checkinLog.orgId, orgId)))
    .orderBy(desc(checkinLog.checkedInAt));

  return data.map((row) => ({
    checkinId: row.id,
    userId: row.userId,
    name: row.profileName ?? "Unknown",
    email: row.profileEmail ?? "",
    type: row.type as CheckinType | null,
    checkedInAt: row.checkedInAt,
    notes: row.notes,
  }));
}

export async function getActiveMembers() {
  const { orgId } = await requireAdminContext();

  const data = await db
    .select({ id: profiles.id, name: profiles.name, email: profiles.email })
    .from(profiles)
    .where(and(eq(profiles.status, "active"), eq(profiles.orgId, orgId)))
    .orderBy(profiles.name);

  return data.map((m) => ({ id: m.id, name: m.name ?? "Unknown", email: m.email }));
}

export async function getCheckinHistory(limit = 50): Promise<CheckinHistoryEntry[]> {
  const { orgId } = await requireAdminContext();

  const data = await db
    .select({
      id: checkinLog.id,
      userId: checkinLog.userId,
      type: checkinLog.type,
      checkedInAt: checkinLog.checkedInAt,
      checkedOutAt: checkinLog.checkedOutAt,
      notes: checkinLog.notes,
      profileName: profiles.name,
      profileEmail: profiles.email,
    })
    .from(checkinLog)
    .leftJoin(profiles, eq(checkinLog.userId, profiles.id))
    .where(eq(checkinLog.orgId, orgId))
    .orderBy(desc(checkinLog.checkedInAt))
    .limit(limit);

  return data.map((row) => ({
    id: row.id,
    userId: row.userId,
    name: row.profileName ?? "Unknown",
    email: row.profileEmail ?? "",
    type: row.type as CheckinType | null,
    checkedInAt: row.checkedInAt,
    checkedOutAt: row.checkedOutAt,
    notes: row.notes,
  }));
}

export async function checkIn(userId: string, type: string, notes: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      await db.insert(checkinLog).values({
        userId,
        type: type || "general",
        notes: notes || null,
        orgId,
      });

      invalidate.adminCheckin();
      track(userId, EVENTS.MEMBER_CHECKED_IN, { type });
    },
    { action: "checkIn" },
  );
}

export async function checkOut(checkinId: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      await db
        .update(checkinLog)
        .set({ checkedOutAt: new Date().toISOString() })
        .where(and(eq(checkinLog.id, checkinId), eq(checkinLog.orgId, orgId)));

      invalidate.adminCheckin();
      track(checkinId, EVENTS.MEMBER_CHECKED_OUT);
    },
    { action: "checkOut" },
  );
}
