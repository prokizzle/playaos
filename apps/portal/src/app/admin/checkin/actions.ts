"use server";

import { dbAdmin } from "@playa-os/db/client";
import { checkinLog, profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { EVENTS, track } from "@playa-os/portal-data/analytics";
import { invalidate } from "@playa-os/portal-infra/cache";
import { NotFoundError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, desc, eq, isNull } from "drizzle-orm";

import { CHECKIN_TYPES, type CheckinHistoryEntry, type CheckinType, type PresenceMember } from "./types";

function isValidCheckinType(value: string): value is CheckinType {
  return (CHECKIN_TYPES as readonly string[]).includes(value);
}

export async function getPresenceList(): Promise<PresenceMember[]> {
  const { orgId } = await requireAdminContext();

  // V1: scope JOIN to orgId so a cross-tenant userId on checkinLog cannot
  // leak member name/email from another org's profile.
  const data = await dbAdmin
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

  const data = await dbAdmin
    .select({ id: profiles.id, name: profiles.name, email: profiles.email })
    .from(profiles)
    .where(and(eq(profiles.status, "active"), eq(profiles.orgId, orgId)))
    .orderBy(profiles.name);

  return data.map((m) => ({ id: m.id, name: m.name ?? "Unknown", email: m.email }));
}

export async function getCheckinHistory(limit = 50): Promise<CheckinHistoryEntry[]> {
  const { orgId } = await requireAdminContext();

  // V1: scope JOIN to orgId.
  const data = await dbAdmin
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
      const member = await dbAdmin.query.profiles.findFirst({
        where: and(eq(profiles.id, userId), eq(profiles.orgId, orgId)),
        columns: { id: true },
      });
      if (!member) throw new NotFoundError("Member");

      // Validate against the DB CHECK-constrained set so invalid values fail
      // with a clear ValidationError instead of a generic DB constraint error.
      const resolvedType: CheckinType = type && isValidCheckinType(type) ? type : "general";
      if (type && !isValidCheckinType(type)) {
        throw new ValidationError(`Invalid check-in type: ${type}`);
      }

      const [inserted] = await dbAdmin
        .insert(checkinLog)
        .values({
          userId,
          type: resolvedType,
          notes: notes || null,
          orgId,
        })
        .returning({ id: checkinLog.id, checkedInAt: checkinLog.checkedInAt });

      invalidate.adminCheckin();
      track(userId, EVENTS.MEMBER_CHECKED_IN, { type: resolvedType }).catch(() => undefined);

      // Return the new row's id + checkedInAt so the optimistic UI can use
      // real ids — using a randomUUID() client-side risked checkOut() never
      // matching a real DB row.
      return { checkinId: inserted.id, checkedInAt: inserted.checkedInAt };
    },
    { action: "checkIn" },
  );
}

export async function checkOut(checkinId: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      // Fetch the userId from the checkin row before update so the analytics
      // track call identifies the member, not the checkin row id. Throw
      // NotFoundError when no matching row — Drizzle UPDATE on zero rows
      // doesn't error, so without this we'd silently report success on
      // stale/cross-org ids.
      const existing = await dbAdmin.query.checkinLog.findFirst({
        where: and(eq(checkinLog.id, checkinId), eq(checkinLog.orgId, orgId)),
        columns: { userId: true },
      });
      if (!existing) throw new NotFoundError("Check-in");

      await dbAdmin
        .update(checkinLog)
        .set({ checkedOutAt: new Date().toISOString() })
        .where(and(eq(checkinLog.id, checkinId), eq(checkinLog.orgId, orgId)));

      invalidate.adminCheckin();
      track(existing.userId, EVENTS.MEMBER_CHECKED_OUT, { checkinId }).catch(() => undefined);
    },
    { action: "checkOut" },
  );
}
