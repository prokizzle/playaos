"use server";

import { dbAdmin } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { getOrgName } from "@playa-os/portal-data/config/org-branding";
import {
  addContactsToGroup,
  createContact,
  findOrCreateContactGroup,
  searchContactByEmail,
} from "@playa-os/portal-data/google/contacts";
import { getValidGoogleAccessToken } from "@playa-os/portal-data/google/tokens";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, eq, inArray } from "drizzle-orm";

import { resolveAdminReadScope } from "@/lib/admin-rendered-scope";
import { eventContactGroupLabel } from "@/lib/event-contact-group";
import type { RenderableEventScope } from "@/lib/request-event-scope";
import { listScopeAttendees } from "@/lib/scope-attendees";

export interface SyncResult {
  created: number;
  skipped: number;
  total: number;
  groupName: string;
}

/** The Google contact group a scope syncs into: one per event, or one per annual camp year. */
function scopeGroupSuffix(scope: RenderableEventScope): string {
  return scope.kind === "event" ? eventContactGroupLabel(scope.event) : String(scope.year);
}

/**
 * Sync the rendered scope's attendees (ADR-132): the event's active participants, or the annual
 * year's rows. Another event in the same year never reaches the group.
 */
export async function syncMembersToGoogleContacts(scopeToken: string) {
  return withErrorHandling(
    async () => {
      const caller = await requireAdminContext();
      const { orgId, profileId } = caller;
      const scope = await resolveAdminReadScope(caller, scopeToken);
      const accessToken = await getValidGoogleAccessToken(profileId);

      const attendees = await listScopeAttendees(orgId, scope);
      const attendingUserIds = attendees.map((a) => a.profileId);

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

      const groupName = `${await getOrgName(orgId)} ${scopeGroupSuffix(scope)}`;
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

export async function getContactsSyncPreview(scopeToken: string) {
  return withErrorHandling(
    async () => {
      // The same scope and rows as the sync, so the preview count matches what will sync.
      const caller = await requireAdminContext();
      const { orgId } = caller;
      const scope = await resolveAdminReadScope(caller, scopeToken);
      const attendees = await listScopeAttendees(orgId, scope);

      const totalCount = attendees.length;
      const attendingUserIds = attendees.map((a) => a.profileId).slice(0, 10);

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
