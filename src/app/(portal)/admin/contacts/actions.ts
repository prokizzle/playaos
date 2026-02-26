"use server";

import { invalidate } from "@/lib/cache";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import {
  addContactsToGroup,
  createContact,
  findOrCreateContactGroup,
  searchContactByEmail,
} from "@/lib/google/contacts";
import { getValidGoogleAccessToken } from "@/lib/google/tokens";
import { createClient, createServiceClient } from "@/lib/supabase/server";

const CONTACT_GROUP_NAME = "Waffles & House Members";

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
      await requireAuth();
      const supabase = await createClient();

      const currentYear = new Date().getFullYear();
      const { data: members } = await supabase
        .from("profiles")
        .select("id, first_name, last_name, name, email, phone, member_camp_years!inner(year)")
        .eq("member_camp_years.year", currentYear)
        .not("email", "is", null)
        .order("name");

      if (!members) return [];

      return members.map((m) => ({
        id: m.id,
        name: m.name ?? `${m.first_name ?? ""} ${m.last_name ?? ""}`.trim(),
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
      const serviceClient = createServiceClient();
      const accessToken = await getValidGoogleAccessToken(serviceClient, user.id);
      const supabase = await createClient();

      const currentYear = new Date().getFullYear();
      const { data: members } = await supabase
        .from("profiles")
        .select("id, first_name, last_name, name, email, phone, member_camp_years!inner(year)")
        .eq("member_camp_years.year", currentYear)
        .not("email", "is", null)
        .order("name");

      if (!members || members.length === 0) {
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

          const firstName = member.first_name ?? "";
          const lastName = member.last_name ?? "";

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
      const user = await requireAuth();
      const serviceClient = createServiceClient();
      const accessToken = await getValidGoogleAccessToken(serviceClient, user.id);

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
