"use server";

import { dbAdmin } from "@playa-os/db/client";
import { memberCampYears, profiles } from "@playa-os/db/schema";
import { requireAdminContext, requireOrgContext } from "@playa-os/portal-auth/context";
import {
  addContactsToGroup,
  createContact,
  findOrCreateContactGroup,
  searchContactByEmail,
} from "@playa-os/portal-data/google/contacts";
import { getValidGoogleAccessToken } from "@playa-os/portal-data/google/tokens";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { invalidate } from "@playa-os/portal-infra/cache";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, eq, inArray, isNotNull } from "drizzle-orm";

const CONTACT_GROUP_NAME = "Camp Members";

export interface SyncPreviewMember {
  id: string;
  name: string;
  email: string;
  phone: string | null;
}

export interface SyncResult {
  created: number;
  skipped: number;
  errors: number;
  total: number;
}

export async function getSyncPreview() {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      // V3: derive year from the camp's active year, not the server clock.
      const activeYear = await getActiveYear(orgId);
      if (!activeYear) return [] as SyncPreviewMember[];
      const currentYear = activeYear.year;

      const attendingYears = await dbAdmin.query.memberCampYears.findMany({
        columns: { userId: true },
        where: and(eq(memberCampYears.year, currentYear), eq(memberCampYears.orgId, orgId)),
      });

      if (attendingYears.length === 0) return [];

      const attendingUserIds = attendingYears.map((cy) => cy.userId);

      const members = await dbAdmin.query.profiles.findMany({
        columns: { id: true, firstName: true, lastName: true, name: true, email: true, phone: true },
        where: and(eq(profiles.orgId, orgId), inArray(profiles.id, attendingUserIds), isNotNull(profiles.email)),
        orderBy: [profiles.name],
      });

      return members.map((m) => ({
        id: m.id,
        name: m.name ?? `${m.firstName ?? ""} ${m.lastName ?? ""}`.trim(),
        email: m.email ?? "",
        phone: m.phone ?? null,
      })) satisfies SyncPreviewMember[];
    },
    { action: "getSyncPreview" },
  );
}

export async function syncMembersToContacts() {
  return withErrorHandling(
    async () => {
      const user = await requireOrgContext();
      const { orgId } = await requireAdminContext();

      // V3: derive year from the camp's active year, not the server clock.
      const activeYear = await getActiveYear(orgId);
      if (!activeYear) {
        return { created: 0, skipped: 0, errors: 0, total: 0 } satisfies SyncResult;
      }
      const currentYear = activeYear.year;

      const attendingYears = await dbAdmin.query.memberCampYears.findMany({
        columns: { userId: true },
        where: and(eq(memberCampYears.year, currentYear), eq(memberCampYears.orgId, orgId)),
      });

      if (attendingYears.length === 0) {
        return { created: 0, skipped: 0, errors: 0, total: 0 } satisfies SyncResult;
      }

      const attendingUserIds = attendingYears.map((cy) => cy.userId);

      const members = await dbAdmin.query.profiles.findMany({
        columns: { id: true, firstName: true, lastName: true, name: true, email: true, phone: true },
        where: and(eq(profiles.orgId, orgId), inArray(profiles.id, attendingUserIds), isNotNull(profiles.email)),
        orderBy: [profiles.name],
      });

      if (members.length === 0) {
        return { created: 0, skipped: 0, errors: 0, total: 0 } satisfies SyncResult;
      }

      // Resolved here rather than at the top: all three early returns above do no Google
      // work, and fetching a token first made them fail with an auth error for an admin
      // who has not connected Google — instead of reporting the nothing-to-do they are.
      const accessToken = await getValidGoogleAccessToken(user.profileId);

      const groupResourceName = await findOrCreateContactGroup(accessToken, CONTACT_GROUP_NAME);

      let created = 0;
      let skipped = 0;
      let errors = 0;
      const newContactResourceNames: string[] = [];

      for (const member of members) {
        try {
          const email = member.email ?? "";
          if (!email) continue;
          const existing = await searchContactByEmail(accessToken, email);

          if (existing) {
            skipped++;
            continue;
          }

          const firstName = member.firstName ?? "";
          const lastName = member.lastName ?? "";

          const result = await createContact(accessToken, {
            firstName,
            lastName,
            email,
            phone: member.phone ?? undefined,
          });

          newContactResourceNames.push(result.resourceName);
          created++;
        } catch {
          errors++;
        }
      }

      if (newContactResourceNames.length > 0) {
        await addContactsToGroup(accessToken, groupResourceName, newContactResourceNames);
      }

      invalidate.adminContactsSync();

      return { created, skipped, errors, total: members.length } satisfies SyncResult;
    },
    { action: "syncMembersToContacts" },
  );
}

export async function deleteContactGroup() {
  return withErrorHandling(
    async () => {
      // Admin gate — this action destroys a whole Google contact group (with
      // `deleteContacts: true`) and must match the admin-only protection on
      // the read/sync actions in the same file. requireAdminContext throws
      // ForbiddenError on a non-admin caller.
      await requireAdminContext();
      const user = await requireOrgContext();
      const accessToken = await getValidGoogleAccessToken(user.profileId);

      const listResponse = await fetch("https://people.googleapis.com/v1/contactGroups?pageSize=100", {
        headers: { Authorization: `Bearer ${accessToken}` },
      });

      if (!listResponse.ok) {
        const errorText = await listResponse.text();
        throw new Error(`Failed to list contact groups (${listResponse.status}): ${errorText}`);
      }

      const listData = await listResponse.json();
      const group = (listData.contactGroups ?? []).find(
        (g: { name: string; groupType: string }) =>
          g.name === CONTACT_GROUP_NAME && g.groupType === "USER_CONTACT_GROUP",
      );

      if (!group) {
        return { deleted: false, message: "Contact group not found" };
      }

      const deleteResponse = await fetch(`https://people.googleapis.com/v1/${group.resourceName}?deleteContacts=true`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${accessToken}` },
      });

      if (!deleteResponse.ok) {
        const error = await deleteResponse.text();
        throw new Error(`Failed to delete contact group: ${error}`);
      }

      invalidate.adminContactsSync();
      return { deleted: true, message: "Contact group and synced contacts deleted" };
    },
    { action: "deleteContactGroup" },
  );
}
