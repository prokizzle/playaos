"use server";

import { and, eq, inArray, isNotNull } from "drizzle-orm";

import { requireAdminContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import { db } from "@/lib/drizzle";
import { memberCampYears, profiles } from "@/lib/drizzle/schema/schema";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import {
  addContactsToGroup,
  createContact,
  findOrCreateContactGroup,
  searchContactByEmail,
} from "@/lib/google/contacts";
import { getValidGoogleAccessToken } from "@/lib/google/tokens";
import { getActiveYear } from "@/lib/queries/active-year";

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

      // Derive year from the camp's active year (V3) — the server clock and
      // the camp's operating year can differ (off-season planning, late-year
      // configuration). `getActiveYear` returns null when nothing is active.
      const activeYear = await getActiveYear(orgId);
      if (!activeYear) {
        return [] as SyncPreviewMember[];
      }
      const currentYear = activeYear.year;

      // Get attending members for this year
      const attendingYears = await db.query.memberCampYears.findMany({
        columns: { userId: true },
        where: and(eq(memberCampYears.year, currentYear), eq(memberCampYears.orgId, orgId)),
      });

      if (attendingYears.length === 0) return [];

      const attendingUserIds = attendingYears.map((cy) => cy.userId);

      const members = await db.query.profiles.findMany({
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
      const user = await requireAuth();
      const { orgId } = await requireAdminContext();
      const accessToken = await getValidGoogleAccessToken(user.id);

      // Derive year from the camp's active year (V3).
      const activeYear = await getActiveYear(orgId);
      if (!activeYear) {
        return { created: 0, skipped: 0, errors: 0, total: 0 } satisfies SyncResult;
      }
      const currentYear = activeYear.year;

      // Get attending members for this year
      const attendingYears = await db.query.memberCampYears.findMany({
        columns: { userId: true },
        where: and(eq(memberCampYears.year, currentYear), eq(memberCampYears.orgId, orgId)),
      });

      if (attendingYears.length === 0) {
        return { created: 0, skipped: 0, errors: 0, total: 0 } satisfies SyncResult;
      }

      const attendingUserIds = attendingYears.map((cy) => cy.userId);

      const members = await db.query.profiles.findMany({
        columns: { id: true, firstName: true, lastName: true, name: true, email: true, phone: true },
        where: and(eq(profiles.orgId, orgId), inArray(profiles.id, attendingUserIds), isNotNull(profiles.email)),
        orderBy: [profiles.name],
      });

      if (members.length === 0) {
        return { created: 0, skipped: 0, errors: 0, total: 0 } satisfies SyncResult;
      }

      // Find or create the contact group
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

      // Add newly created contacts to the group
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
      const user = await requireAuth();
      const accessToken = await getValidGoogleAccessToken(user.id);

      // Find the group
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

      // Delete the group (deleteContacts: true removes contacts too)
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
