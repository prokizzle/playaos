"use server";

import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import {
  addContactsToGroup,
  createContact,
  findOrCreateContactGroup,
  searchContactByEmail,
} from "@/lib/google/contacts";
import { getValidGoogleAccessToken } from "@/lib/google/tokens";
import { assertLegacyBackend } from "@/lib/playaos/legacy-only";
import { createClient, createServiceClient } from "@/lib/supabase/server";

export interface SyncResult {
  created: number;
  skipped: number;
  total: number;
  groupName: string;
}

export async function syncMembersToGoogleContacts() {
  return withErrorHandling(
    async () => {
      assertLegacyBackend("Google Contacts sync");
      const user = await requireAuth();
      const serviceClient = createServiceClient();
      const accessToken = await getValidGoogleAccessToken(serviceClient, user.id);

      // Query attending members (row in member_camp_years = attending)
      const supabase = await createClient();
      const year = new Date().getFullYear();
      const { data: campYearRows } = await supabase.from("member_camp_years").select("user_id").eq("year", year);

      const attendingUserIds = (campYearRows ?? []).map((r: { user_id: string }) => r.user_id);

      const { data: memberRows } =
        attendingUserIds.length > 0
          ? await supabase
              .from("profiles")
              .select("first_name, last_name, name, email, phone, playa_name")
              .in("id", attendingUserIds)
          : {
              data: [] as {
                first_name: string | null;
                last_name: string | null;
                name: string | null;
                email: string;
                phone: string | null;
                playa_name: string | null;
              }[],
            };

      const members = memberRows ?? [];

      if (!members || members.length === 0) {
        return { created: 0, skipped: 0, total: 0, groupName: "" };
      }

      const groupName = `Waffles & House ${year}`;
      const groupResourceName = await findOrCreateContactGroup(accessToken, groupName);

      let created = 0;
      let skipped = 0;
      const newContactResourceNames: string[] = [];

      for (const member of members) {
        // Check if contact already exists
        const existing = await searchContactByEmail(accessToken, member.email);

        if (existing) {
          // Already exists — add to group but don't recreate
          newContactResourceNames.push(existing);
          skipped++;
          continue;
        }

        const result = await createContact(accessToken, {
          firstName: member.first_name ?? "",
          lastName: member.last_name ?? "",
          email: member.email,
          phone: member.phone ?? undefined,
          nickname: member.playa_name ?? undefined,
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
      assertLegacyBackend("Google Contacts sync");
      await requireAuth();
      const supabase = await createClient();
      const currentYear = new Date().getFullYear();

      const { data: campYearRows, count } = await supabase
        .from("member_camp_years")
        .select("user_id", { count: "exact" })
        .eq("year", currentYear);

      const attendingUserIds = (campYearRows ?? []).map((r: { user_id: string }) => r.user_id).slice(0, 10);

      const { data: previewMembers } =
        attendingUserIds.length > 0
          ? await supabase
              .from("profiles")
              .select("first_name, last_name, name, email, phone, playa_name")
              .in("id", attendingUserIds)
              .limit(10)
          : {
              data: [] as {
                first_name: string | null;
                last_name: string | null;
                name: string | null;
                email: string;
                phone: string | null;
                playa_name: string | null;
              }[],
            };

      return {
        preview: (previewMembers ?? []).map((m) => {
          return {
            name: m.name ?? `${m.first_name ?? ""} ${m.last_name ?? ""}`.trim(),
            email: m.email,
            phone: m.phone,
            playaName: m.playa_name,
          };
        }),
        totalCount: count ?? 0,
      };
    },
    { action: "getContactsSyncPreview" },
  );
}
