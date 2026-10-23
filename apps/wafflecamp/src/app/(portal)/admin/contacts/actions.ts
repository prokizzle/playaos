"use server";

import { invalidate } from "@/lib/cache";
import { AuthError, ValidationError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import { GOOGLE_CONTACTS_SCOPES } from "@/lib/google/constants";
import {
  addContactsToGroup,
  type ContactInput,
  createContact,
  deleteContact as deleteGoogleContactApi,
  findOrCreateContactGroup,
  getContact,
  searchContactByEmail,
  searchContactByPhone,
  updateContact,
} from "@/lib/google/contacts";
import { hasAllScopes } from "@/lib/google/scopes";
import { getValidGoogleAccessToken } from "@/lib/google/tokens";
import { assertLegacyBackend } from "@/lib/playaos/legacy-only";
import { ADMIN_LEVEL_ROLES, hasProfileRole } from "@/lib/queries";
import { createServiceClient } from "@/lib/supabase/server";

const CONTACT_GROUP_NAME = "Waffles & House Members";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Get a valid Google access token for the current admin user.
 * Verifies Google Contacts scope is granted (admin role is checked separately by requireAdmin).
 */
async function getValidAccessToken(
  serviceClient: ReturnType<typeof createServiceClient>,
  userId: string,
): Promise<string> {
  const hasScopeGranted = await hasAllScopes(serviceClient, userId, GOOGLE_CONTACTS_SCOPES);
  if (!hasScopeGranted) {
    throw new ValidationError("Google Contacts scope not granted. Please connect Google Contacts in Settings.");
  }

  return getValidGoogleAccessToken(serviceClient, userId);
}

/**
 * Verify the current user is an admin. Returns user id.
 */
async function requireAdmin(): Promise<string> {
  const user = await requireAuth();
  const serviceClient = createServiceClient();
  const isAdmin = await hasProfileRole(serviceClient, user.id, ADMIN_LEVEL_ROLES);
  if (!isAdmin) {
    throw new AuthError("Admin access required");
  }

  return user.id;
}

/**
 * Build a ContactInput from a profile row.
 */
function toContactInput(profile: {
  firstName: string;
  lastName: string;
  email: string;
  phone: string | null;
  birthday: string | null;
}): ContactInput {
  return {
    firstName: profile.firstName,
    lastName: profile.lastName,
    email: profile.email,
    phone: profile.phone ?? undefined,
    birthday: profile.birthday ?? undefined,
  };
}

/**
 * Core logic for syncing a single contact to Google.
 * Shared by syncSingleContact and syncAllContacts to avoid recursive action calls.
 */
async function syncOneContact(
  accessToken: string,
  serviceClient: ReturnType<typeof createServiceClient>,
  adminUserId: string,
  profile: {
    id: string;
    firstName: string;
    lastName: string;
    email: string;
    phone: string | null;
    birthday: string | null;
  },
  groupResourceName: string,
): Promise<{ status: "created" | "updated"; resourceName: string }> {
  const contactInput = toContactInput(profile);

  // Check for existing sync record (PGRST116 = no rows, which is expected for first sync)
  const { data: syncRecord, error: syncLookupError } = await serviceClient
    .from("google_contact_sync")
    .select("google_resource_name, sync_status")
    .eq("admin_user_id", adminUserId)
    .eq("profile_id", profile.id)
    .single();

  if (syncLookupError && syncLookupError.code !== "PGRST116") {
    throw new Error(`Failed to look up sync record: ${syncLookupError.message}`);
  }

  let resourceName: string | null = null;
  let status: "created" | "updated" = "created";

  // If we have an existing sync record with a resource name, try to update
  if (syncRecord?.google_resource_name && syncRecord.sync_status !== "deleted") {
    const existing = await getContact(accessToken, syncRecord.google_resource_name);
    if (existing?.etag) {
      await updateContact(accessToken, syncRecord.google_resource_name, contactInput, existing.etag);
      resourceName = syncRecord.google_resource_name;
      status = "updated";
    }
    // If not found in Google, fall through to create/search below
  }

  // No existing contact — search by email, then phone
  if (!resourceName) {
    let foundResourceName: string | null = null;

    foundResourceName = await searchContactByEmail(accessToken, profile.email);
    if (!foundResourceName && profile.phone) {
      foundResourceName = await searchContactByPhone(accessToken, profile.phone);
    }

    if (foundResourceName) {
      // Found existing Google contact — update it
      const existing = await getContact(accessToken, foundResourceName);
      if (existing?.etag) {
        await updateContact(accessToken, foundResourceName, contactInput, existing.etag);
      }
      resourceName = foundResourceName;
      status = "updated";
    } else {
      // Create new contact
      const result = await createContact(accessToken, contactInput);
      resourceName = result.resourceName;
      status = "created";
    }
  }

  // Add contact to the group
  await addContactsToGroup(accessToken, groupResourceName, [resourceName]);

  // Upsert sync record
  const { error: upsertError } = await serviceClient.from("google_contact_sync").upsert(
    {
      admin_user_id: adminUserId,
      profile_id: profile.id,
      google_resource_name: resourceName,
      sync_status: "synced",
      synced_at: new Date().toISOString(),
      error_message: null,
    },
    { onConflict: "admin_user_id,profile_id" },
  );

  if (upsertError) {
    throw new Error(`Failed to upsert sync record: ${upsertError.message}`);
  }

  return { status, resourceName };
}

// ---------------------------------------------------------------------------
// Server Actions
// ---------------------------------------------------------------------------

/**
 * Sync a single profile to Google Contacts.
 */
export async function syncSingleContact(profileId: string) {
  return withErrorHandling(
    async () => {
      assertLegacyBackend("Google Contacts");
      const adminUserId = await requireAdmin();
      const serviceClient = createServiceClient();
      const accessToken = await getValidAccessToken(serviceClient, adminUserId);

      // Fetch profile data
      const { data: profile, error: profileError } = await serviceClient
        .from("profiles")
        .select("id, first_name, last_name, email, phone, birthday")
        .eq("id", profileId)
        .single();

      if (profileError || !profile) {
        throw new Error(`Profile not found: ${profileId}`);
      }

      const mappedProfile = {
        id: profile.id,
        firstName: profile.first_name,
        lastName: profile.last_name,
        email: profile.email,
        phone: profile.phone,
        birthday: profile.birthday,
      };

      const groupResourceName = await findOrCreateContactGroup(accessToken, CONTACT_GROUP_NAME);
      const result = await syncOneContact(accessToken, serviceClient, adminUserId, mappedProfile, groupResourceName);

      invalidate.adminContactsSync();

      return result;
    },
    { action: "syncSingleContact" },
  );
}

/**
 * Sync all approved/active member and admin profiles to Google Contacts.
 */
export async function syncAllContacts() {
  return withErrorHandling(
    async () => {
      assertLegacyBackend("Google Contacts");
      const adminUserId = await requireAdmin();
      const serviceClient = createServiceClient();
      const accessToken = await getValidAccessToken(serviceClient, adminUserId);

      // Query all eligible profiles
      const { data: rawProfiles, error: profilesError } = await serviceClient
        .from("profiles")
        .select("id, first_name, last_name, email, phone, birthday")
        .in("role", ["member", "admin"])
        .in("status", ["active"])
        .eq("is_test_account", false);

      if (profilesError) {
        throw new Error(`Failed to fetch profiles: ${profilesError.message}`);
      }

      const allProfiles = (rawProfiles ?? []).map((p) => ({
        id: p.id,
        firstName: p.first_name,
        lastName: p.last_name,
        email: p.email,
        phone: p.phone,
        birthday: p.birthday,
      }));

      const groupResourceName = await findOrCreateContactGroup(accessToken, CONTACT_GROUP_NAME);

      let synced = 0;
      let created = 0;
      let updated = 0;
      let failed = 0;
      const errors: Array<{ profileId: string; name: string; error: string }> = [];

      for (let i = 0; i < allProfiles.length; i++) {
        const profile = allProfiles[i];
        try {
          const result = await syncOneContact(accessToken, serviceClient, adminUserId, profile, groupResourceName);

          synced++;
          if (result.status === "created") created++;
          else updated++;
        } catch (error) {
          failed++;
          const errorMessage = error instanceof Error ? error.message : String(error);
          const name = `${profile.firstName} ${profile.lastName}`.trim();
          errors.push({ profileId: profile.id, name, error: errorMessage });

          // Record failure — only update status/error, preserve existing google_resource_name
          await serviceClient.from("google_contact_sync").upsert(
            {
              admin_user_id: adminUserId,
              profile_id: profile.id,
              sync_status: "failed",
              synced_at: new Date().toISOString(),
              error_message: errorMessage,
            },
            { onConflict: "admin_user_id,profile_id", ignoreDuplicates: false },
          );
        }
      }

      invalidate.adminContactsSync();

      return {
        total: allProfiles.length,
        synced,
        created,
        updated,
        failed,
        errors,
      };
    },
    { action: "syncAllContacts" },
  );
}

/**
 * Delete a synced contact from Google Contacts.
 */
export async function deleteGoogleContact(profileId: string) {
  return withErrorHandling(
    async () => {
      assertLegacyBackend("Google Contacts");
      const adminUserId = await requireAdmin();
      const serviceClient = createServiceClient();
      const accessToken = await getValidAccessToken(serviceClient, adminUserId);

      // Look up sync record
      const { data: syncRecord } = await serviceClient
        .from("google_contact_sync")
        .select("google_resource_name")
        .eq("admin_user_id", adminUserId)
        .eq("profile_id", profileId)
        .single();

      if (!syncRecord?.google_resource_name) {
        throw new Error("No synced Google contact found for this profile");
      }

      await deleteGoogleContactApi(accessToken, syncRecord.google_resource_name);

      // Update sync record to deleted
      const { error: updateError } = await serviceClient
        .from("google_contact_sync")
        .update({
          sync_status: "deleted",
          synced_at: new Date().toISOString(),
        })
        .eq("admin_user_id", adminUserId)
        .eq("profile_id", profileId);

      if (updateError) {
        throw new Error(`Failed to update sync record: ${updateError.message}`);
      }

      invalidate.adminContactsSync();
    },
    { action: "deleteGoogleContact" },
  );
}

/**
 * Get contact detail from Google for a given resource name.
 */
export async function getGoogleContactDetail(resourceName: string) {
  return withErrorHandling(
    async () => {
      assertLegacyBackend("Google Contacts");
      const adminUserId = await requireAdmin();
      const serviceClient = createServiceClient();
      const accessToken = await getValidAccessToken(serviceClient, adminUserId);

      const person = await getContact(accessToken, resourceName);
      if (!person) {
        throw new Error("Contact not found in Google");
      }

      const name = person.names?.[0];
      const email = person.emailAddresses?.[0]?.value ?? "";
      const phone = person.phoneNumbers?.[0]?.value ?? null;

      let birthday: string | null = null;
      const bday = person.birthdays?.[0]?.date;
      if (bday?.year && bday?.month && bday?.day) {
        birthday = `${bday.year}-${String(bday.month).padStart(2, "0")}-${String(bday.day).padStart(2, "0")}`;
      }

      return {
        name: [name?.givenName, name?.familyName].filter(Boolean).join(" ") || "Unknown",
        email,
        phone,
        birthday,
      };
    },
    { action: "getGoogleContactDetail" },
  );
}

/**
 * Delete the "Waffles & House Members" contact group and all contacts in it.
 * Used by the Google Data Management page.
 */
export async function deleteContactGroup() {
  return withErrorHandling(
    async () => {
      assertLegacyBackend("Google Contacts");
      const adminUserId = await requireAdmin();
      const serviceClient = createServiceClient();
      const accessToken = await getValidAccessToken(serviceClient, adminUserId);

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

/**
 * Count profiles that are not yet synced to Google Contacts for the current admin.
 */
export async function getUnsyncedCount() {
  return withErrorHandling(
    async () => {
      assertLegacyBackend("Google Contacts");
      const adminUserId = await requireAdmin();
      const admin = createServiceClient();

      // Fetch profile IDs that are already synced (non-deleted) for this admin
      const { data: syncedRecords, error: syncError } = await admin
        .from("google_contact_sync")
        .select("profile_id")
        .eq("admin_user_id", adminUserId)
        .neq("sync_status", "deleted");

      if (syncError) {
        throw new Error(`Failed to fetch sync records: ${syncError.message}`);
      }

      const syncedProfileIds = (syncedRecords ?? []).map((r) => r.profile_id);

      // Count eligible profiles that are not in the synced set
      let query = admin
        .from("profiles")
        .select("id", { count: "exact", head: true })
        .in("role", ["member", "admin"])
        .in("status", ["active"])
        .eq("is_test_account", false);

      if (syncedProfileIds.length > 0) {
        query = query.not("id", "in", `(${syncedProfileIds.join(",")})`);
      }

      const { count: unsyncedCount, error: countError } = await query;

      if (countError) {
        throw new Error(`Failed to count unsynced profiles: ${countError.message}`);
      }

      return unsyncedCount ?? 0;
    },
    { action: "getUnsyncedCount" },
  );
}
