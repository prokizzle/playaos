"use server";

import { and, eq, inArray } from "drizzle-orm";

import { getCampBranding } from "@/config/camp";
import { requireAdminContext } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { memberCampYears, profiles } from "@/lib/drizzle/schema/schema";
import { withErrorHandling } from "@/lib/errors/handler";
import {
  addContactsToGroup,
  createContact,
  findOrCreateContactGroup,
  searchContactByEmail,
} from "@/lib/google/contacts";
import { getValidGoogleAccessToken } from "@/lib/google/tokens";
import { getActiveYear } from "@/lib/queries/active-year";

export interface SyncResult {
  created: number;
  skipped: number;
  total: number;
  groupName: string;
}

export async function syncMembersToGoogleContacts() {
  return withErrorHandling(
    async () => {
      const { orgId, profileId } = await requireAdminContext();
      const accessToken = await getValidGoogleAccessToken(profileId);

      // V3: derive year from the camp's active year, not the server clock.
      const activeYear = await getActiveYear(orgId);
      if (!activeYear) {
        return { created: 0, skipped: 0, total: 0, groupName: "" } satisfies SyncResult;
      }
      const year = activeYear.year;
      const campYearRows = await db
        .select({ userId: memberCampYears.userId })
        .from(memberCampYears)
        .where(and(eq(memberCampYears.year, year), eq(memberCampYears.orgId, orgId)));

      const attendingUserIds = campYearRows.map((r) => r.userId);

      const members =
        attendingUserIds.length > 0
          ? await db
              .select({
                firstName: profiles.firstName,
                lastName: profiles.lastName,
                name: profiles.name,
                email: profiles.email,
                phone: profiles.phone,
                playaName: profiles.playaName,
              })
              .from(profiles)
              .where(and(inArray(profiles.id, attendingUserIds), eq(profiles.orgId, orgId)))
          : [];

      if (members.length === 0) {
        return { created: 0, skipped: 0, total: 0, groupName: "" };
      }

      const groupName = `${getCampBranding().name} ${year}`;
      const groupResourceName = await findOrCreateContactGroup(accessToken, groupName);

      let created = 0;
      let skipped = 0;
      const newContactResourceNames: string[] = [];

      for (const member of members) {
        // Check if contact already exists
        const existing = await searchContactByEmail(accessToken, member.email);

        if (existing) {
          // Already exists -- add to group but don't recreate
          newContactResourceNames.push(existing);
          skipped++;
          continue;
        }

        const result = await createContact(accessToken, {
          firstName: member.firstName ?? "",
          lastName: member.lastName ?? "",
          email: member.email,
          phone: member.phone ?? undefined,
          nickname: member.playaName ?? undefined,
        });

        newContactResourceNames.push(result.resourceName);
        created++;
      }

      // Add all contacts to the group
      await addContactsToGroup(accessToken, groupResourceName, newContactResourceNames);

      return { created, skipped, total: members.length, groupName } satisfies SyncResult;
    },
    { action: "syncMembersToGoogleContacts" },
  );
}

export async function getContactsSyncPreview() {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      // V3: match the sync's active-year derivation so the preview count
      // is the count that will actually sync.
      const activeYear = await getActiveYear(orgId);
      if (!activeYear) {
        return { preview: [], totalCount: 0 };
      }
      const currentYear = activeYear.year;

      const campYearRows = await db
        .select({ userId: memberCampYears.userId })
        .from(memberCampYears)
        .where(and(eq(memberCampYears.year, currentYear), eq(memberCampYears.orgId, orgId)));

      const totalCount = campYearRows.length;
      const attendingUserIds = campYearRows.map((r) => r.userId).slice(0, 10);

      const previewMembers =
        attendingUserIds.length > 0
          ? await db
              .select({
                firstName: profiles.firstName,
                lastName: profiles.lastName,
                name: profiles.name,
                email: profiles.email,
                phone: profiles.phone,
                playaName: profiles.playaName,
              })
              .from(profiles)
              .where(and(inArray(profiles.id, attendingUserIds), eq(profiles.orgId, orgId)))
              .limit(10)
          : [];

      return {
        preview: previewMembers.map((m) => ({
          name: m.name ?? `${m.firstName ?? ""} ${m.lastName ?? ""}`.trim(),
          email: m.email,
          phone: m.phone,
          playaName: m.playaName,
        })),
        totalCount,
      };
    },
    { action: "getContactsSyncPreview" },
  );
}
