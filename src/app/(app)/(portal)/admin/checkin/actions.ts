"use server";

import { and, desc, eq, isNull } from "drizzle-orm";

import { EVENTS, track } from "@/lib/analytics";
import { requireAdminContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import { db } from "@/lib/drizzle";
import { checkinLog, profiles } from "@/lib/drizzle/schema/schema";
import { NotFoundError, ValidationError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";

import { CHECKIN_TYPES, type CheckinHistoryEntry, type CheckinType, type PresenceMember } from "./types";

function isValidCheckinType(value: string): value is CheckinType {
  return (CHECKIN_TYPES as readonly string[]).includes(value);
}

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
    .leftJoin(profiles, and(eq(checkinLog.userId, profiles.id), eq(profiles.orgId, orgId)))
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
    .leftJoin(profiles, and(eq(checkinLog.userId, profiles.id), eq(profiles.orgId, orgId)))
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

      // Verify userId belongs to current org before inserting. The FK on
      // checkin_log.user_id targets profiles.id only (no composite with
      // org_id), so without this check an admin in org A could insert a
      // check-in row referencing a profile from org B.
      const member = await db.query.profiles.findFirst({
        where: and(eq(profiles.id, userId), eq(profiles.orgId, orgId)),
        columns: { id: true },
      });
      if (!member) throw new NotFoundError("Member");

      const resolvedType: CheckinType = type && isValidCheckinType(type) ? type : "general";
      if (type && !isValidCheckinType(type)) {
        throw new ValidationError(`Invalid check-in type: ${type}`);
      }

      const [inserted] = await db
        .insert(checkinLog)
        .values({
          userId,
          type: resolvedType,
          notes: notes || null,
          orgId,
        })
        .returning({ id: checkinLog.id, checkedInAt: checkinLog.checkedInAt });

      invalidate.adminCheckin();
      track(userId, EVENTS.MEMBER_CHECKED_IN, { type: resolvedType });

      return { checkinId: inserted.id, checkedInAt: inserted.checkedInAt };
    },
    { action: "checkIn" },
  );
}

export async function checkOut(checkinId: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      // Drizzle UPDATE on zero rows doesn't error, so we'd silently report
      // success on stale/cross-org ids without this lookup.
      const existing = await db.query.checkinLog.findFirst({
        where: and(eq(checkinLog.id, checkinId), eq(checkinLog.orgId, orgId)),
        columns: { userId: true },
      });
      if (!existing) throw new NotFoundError("Check-in");

      await db
        .update(checkinLog)
        .set({ checkedOutAt: new Date().toISOString() })
        .where(and(eq(checkinLog.id, checkinId), eq(checkinLog.orgId, orgId)));

      invalidate.adminCheckin();
      track(existing.userId, EVENTS.MEMBER_CHECKED_OUT, { checkinId });
    },
    { action: "checkOut" },
  );
}
