"use server";

import { dbAdmin } from "@playa-os/db/client";
import { memberCampYears, profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { getOrgName } from "@playa-os/portal-data/config/org-branding";
import {
  addContactsToGroup,
  createContact,
  findOrCreateContactGroup,
  searchContactByEmail,
} from "@playa-os/portal-data/google/contacts";
import { getValidGoogleAccessToken } from "@playa-os/portal-data/google/tokens";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, eq, inArray } from "drizzle-orm";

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

      // V3: derive year from camp's active year (server clock can diverge
      // from operating year during off-season planning / late-config setups).
      const activeYear = await getActiveYear(orgId);
      if (!activeYear) {
        return { created: 0, skipped: 0, total: 0, groupName: "" } satisfies SyncResult;
      }
      const year = activeYear.year;

      const campYearRows = await dbAdmin
        .select({ userId: memberCampYears.userId })
        .from(memberCampYears)
        .where(and(eq(memberCampYears.year, year), eq(memberCampYears.orgId, orgId)));

      const attendingUserIds = campYearRows.map((r) => r.userId);

      const members =
        attendingUserIds.length > 0
          ? await dbAdmin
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
        return { created: 0, skipped: 0, total: 0, groupName: "" } satisfies SyncResult;
      }

      const groupName = `${await getOrgName(orgId)} ${year}`;
      const groupResourceName = await findOrCreateContactGroup(accessToken, groupName);

      let created = 0;
      let skipped = 0;
      const newContactResourceNames: string[] = [];

      for (const member of members) {
        // Google Contacts keys on email; a member with no address on file (ADR-060)
        // cannot be matched or created, so skip rather than sync a blank.
        if (!member.email) {
          skipped++;
          continue;
        }
        const existing = await searchContactByEmail(accessToken, member.email);

        if (existing) {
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

      // V3: same active-year derivation as sync (preview must match what will
      // actually sync; otherwise admins see one count + sync runs on another).
      const activeYear = await getActiveYear(orgId);
      if (!activeYear) {
        return { preview: [], totalCount: 0 };
      }
      const currentYear = activeYear.year;

      const campYearRows = await dbAdmin
        .select({ userId: memberCampYears.userId })
        .from(memberCampYears)
        .where(and(eq(memberCampYears.year, currentYear), eq(memberCampYears.orgId, orgId)));

      const totalCount = campYearRows.length;
      const attendingUserIds = campYearRows.map((r) => r.userId).slice(0, 10);

      const previewMembers =
        attendingUserIds.length > 0
          ? await dbAdmin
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
