"use server";

import { dbAdmin } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import { requireAdminContext, requireOrgContext } from "@playa-os/portal-auth/context";
import {
  addContactsToGroup,
  createContact,
  findOrCreateContactGroup,
  searchContactByEmail,
} from "@playa-os/portal-data/google/contacts";
import { getValidGoogleAccessToken } from "@playa-os/portal-data/google/tokens";
import { invalidate } from "@playa-os/portal-infra/cache";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, eq, inArray, isNotNull } from "drizzle-orm";

import { resolveAdminReadScope } from "@/lib/admin-rendered-scope";
import { eventContactGroupLabel } from "@/lib/event-contact-group";
import type { RenderableEventScope } from "@/lib/request-event-scope";
import { listScopeAttendees } from "@/lib/scope-attendees";

const CONTACT_GROUP_NAME = "Camp Members";

/**
 * The Google group a scope syncs into and deletes: one per event, so syncing event B never merges
 * into event A's group. The annual path keeps the original group, so a no-event org is unchanged.
 */
function contactGroupName(scope: RenderableEventScope): string {
  return scope.kind === "event" ? `${CONTACT_GROUP_NAME} ${eventContactGroupLabel(scope.event)}` : CONTACT_GROUP_NAME;
}

/**
 * Whether a scope's group holds only contacts this sync created. An event group also lists
 * attendees already in the account, who may belong to another event's or the annual group, so
 * deleting it removes the group and keeps the contacts. The annual group keeps its original
 * behaviour: it lists only contacts it created, and deleting it deletes them.
 */
function groupOwnsItsContacts(scope: RenderableEventScope): boolean {
  return scope.kind !== "event";
}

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

/** Preview and sync read the same rows: the rendered scope's attendees (ADR-132). */
export async function getSyncPreview(scopeToken: string) {
  return withErrorHandling(
    async () => {
      const caller = await requireAdminContext();
      const { orgId } = caller;
      const scope = await resolveAdminReadScope(caller, scopeToken);
      const attendees = await listScopeAttendees(orgId, scope);

      if (attendees.length === 0) return [];

      const attendingUserIds = attendees.map((a) => a.profileId);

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

export async function syncMembersToContacts(scopeToken: string) {
  return withErrorHandling(
    async () => {
      const user = await requireOrgContext();
      const caller = await requireAdminContext();
      const { orgId } = caller;
      const scope = await resolveAdminReadScope(caller, scopeToken);
      const attendees = await listScopeAttendees(orgId, scope);

      if (attendees.length === 0) {
        return { created: 0, skipped: 0, errors: 0, total: 0 } satisfies SyncResult;
      }

      const attendingUserIds = attendees.map((a) => a.profileId);

      const members = await dbAdmin.query.profiles.findMany({
        columns: { id: true, firstName: true, lastName: true, name: true, email: true, phone: true },
        where: and(eq(profiles.orgId, orgId), inArray(profiles.id, attendingUserIds), isNotNull(profiles.email)),
        orderBy: [profiles.name],
      });

      if (members.length === 0) {
        return { created: 0, skipped: 0, errors: 0, total: 0 } satisfies SyncResult;
      }

      // Resolved here rather than at the top: both early returns above do no Google
      // work, and fetching a token first made them fail with an auth error for an admin
      // who has not connected Google — instead of reporting the nothing-to-do they are.
      const accessToken = await getValidGoogleAccessToken(user.profileId);

      const groupResourceName = await findOrCreateContactGroup(accessToken, contactGroupName(scope));

      let created = 0;
      let skipped = 0;
      let errors = 0;
      const groupMemberResourceNames: string[] = [];

      for (const member of members) {
        try {
          const email = member.email ?? "";
          if (!email) continue;
          const existing = await searchContactByEmail(accessToken, email);

          if (existing) {
            skipped++;
            // An event group lists every attendee, including contacts the account already had.
            if (!groupOwnsItsContacts(scope)) groupMemberResourceNames.push(existing);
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

          groupMemberResourceNames.push(result.resourceName);
          created++;
        } catch {
          errors++;
        }
      }

      if (groupMemberResourceNames.length > 0) {
        await addContactsToGroup(accessToken, groupResourceName, groupMemberResourceNames);
      }

      invalidate.adminContactsSync();

      return { created, skipped, errors, total: members.length } satisfies SyncResult;
    },
    { action: "syncMembersToContacts" },
  );
}

/** Deletes the rendered scope's group only (ADR-132): the token is re-authorized like the sync's. */
export async function deleteContactGroup(scopeToken: string) {
  return withErrorHandling(
    async () => {
      // Admin gate — this action destroys a whole Google contact group (and, for the
      // annual group, its contacts) and must match the admin-only protection on the
      // read/sync actions in the same file. requireAdminContext throws ForbiddenError
      // on a non-admin caller.
      const caller = await requireAdminContext();
      const scope = await resolveAdminReadScope(caller, scopeToken);
      const groupName = contactGroupName(scope);
      const deleteContacts = groupOwnsItsContacts(scope);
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
        (g: { name: string; groupType: string }) => g.name === groupName && g.groupType === "USER_CONTACT_GROUP",
      );

      if (!group) {
        return { deleted: false, message: "Contact group not found" };
      }

      const deleteResponse = await fetch(
        `https://people.googleapis.com/v1/${group.resourceName}?deleteContacts=${deleteContacts}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${accessToken}` },
        },
      );

      if (!deleteResponse.ok) {
        const error = await deleteResponse.text();
        throw new Error(`Failed to delete contact group: ${error}`);
      }

      invalidate.adminContactsSync();
      return {
        deleted: true,
        message: deleteContacts ? "Contact group and synced contacts deleted" : "Contact group deleted; contacts kept",
      };
    },
    { action: "deleteContactGroup" },
  );
}
