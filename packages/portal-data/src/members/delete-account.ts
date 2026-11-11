import "server-only";

import { flagLegacyMirrorWrite } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema/profiles";
import { ConflictError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { createServiceClient } from "@playa-os/portal-infra/supabase/server";
import { sql } from "drizzle-orm";
import { z } from "zod";

interface Membership extends Record<string, unknown> {
  id: string;
  org_id: string;
  email: string | null;
}
interface OwnedObject extends Record<string, unknown> {
  bucket_id: string;
  name: string;
}

/** Kept as tombstones so dues attribution, audit references and signed contracts survive. */
const TOMBSTONE = {
  email: null,
  phone: null,
  emergencyContact: null,
  birthday: null,
  profilePhotoPath: null,
  profilePhotoOriginalPath: null,
  firstName: "Deleted account",
  lastName: "",
  role: "member",
  status: "inactive",
  dietaryRestrictions: [],
  hasEpipen: false,
  tshirtSize: null,
  shiftCapabilities: [],
  adminRoles: [],
  emergencyContactName: null,
  emergencyContactRelationship: null,
  emergencyContactPhone: null,
  bio: null,
  is747Alumni: false,
  isDeveloper: false,
  playaName: null,
  homeCity: null,
  socialMedia: {},
  showSocialsInDirectory: false,
  emailMarketingOptIn: false,
  smsOptIn: false,
  whatsappOptIn: false,
  marketingOptInAt: null,
  marketingOptOutAt: null,
  adminNotificationPrefs: {},
  whatsappJoinedAt: null,
  meownualAcknowledgedAt: null,
  bikeRentalInterest: null,
  selectedDuesTier: null,
  otherAllergies: null,
  teamInterests: [],
  invitedAt: null,
  notificationsLastSeenAt: null,
  pushNotificationPrefs: {},
  burningManBefore: null,
  customFields: {},
  onboardingPasswordDone: false,
  crowdedContactId: null,
  crowdedSyncPending: false,
} satisfies Partial<typeof profiles.$inferInsert>;

const PERSONAL_TABLES = [
  ["phone_verifications", "user_id"],
  ["device_tokens", "user_id"],
  ["push_settings", "user_id"],
  ["push_queue", "user_id"],
  ["push_logs", "user_id"],
  ["member_packing_items", "user_id"],
  ["member_custom_packing_items", "user_id"],
  ["member_checklist_progress", "user_id"],
  ["member_custom_checklist_items", "user_id"],
  ["member_group_members", "profile_id"],
  ["admin_team_members", "user_id"],
  ["shelter_assignments", "user_id"],
  ["member_tag_assignments", "user_id"],
  ["member_camp_years", "user_id"],
  ["member_commitments", "member_id"],
  ["profile_calendar_feed_tokens", "profile_id"],
  ["exchange_codes", "profile_id"],
  ["refresh_tokens", "profile_id"],
  ["document_reminders", "user_id"],
  ["referrals", "referrer_id"],
  ["email_broadcast_recipients", "user_id"],
] as const;

/** Privileged domain function: callers MUST obtain this id from auth.getUser(), never form input. */
export async function deleteOwnAccount(verifiedSupabaseUserId: string) {
  if (!z.uuid().safeParse(verifiedSupabaseUserId).success) {
    throw new ValidationError("A verified authenticated account is required");
  }
  const service = createServiceClient();
  let memberships: Membership[];
  try {
    memberships = await dbAdmin.transaction(async (tx) => {
      // Serialize deletion preflight against concurrent ownership/profile changes.
      await tx.execute(sql`LOCK TABLE public.profiles, public.organizations IN SHARE ROW EXCLUSIVE MODE`);
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended('account-deletion-admin:' || org_id::text, 0))
        FROM (SELECT DISTINCT org_id FROM public.profiles WHERE supabase_user_id = ${verifiedSupabaseUserId} ORDER BY org_id) camps`);
      const owners = await tx.execute<{ name: string }>(sql`
        SELECT name FROM public.organizations WHERE owner_supabase_user_id = ${verifiedSupabaseUserId}`);
      if (owners.length > 0) {
        throw new ConflictError("Transfer ownership of every camp you own before deleting your account.");
      }
      const soleAdmins = await tx.execute<{ name: string }>(sql`
        SELECT o.name FROM public.organizations o JOIN public.profiles p ON p.org_id = o.id
        WHERE p.supabase_user_id = ${verifiedSupabaseUserId} AND p.role IN ('admin', 'super_admin')
          AND p.status IN ('approved', 'active') AND NOT EXISTS (
            SELECT 1 FROM public.profiles other WHERE other.org_id = o.id
              AND other.supabase_user_id IS NOT NULL AND other.supabase_user_id <> ${verifiedSupabaseUserId}
              AND other.role IN ('admin', 'super_admin') AND other.status IN ('approved', 'active')
              AND NOT EXISTS (SELECT 1 FROM public.account_deletions d WHERE d.supabase_user_id = other.supabase_user_id)
          )`);
      if (soleAdmins.length > 0) {
        throw new ConflictError("Assign another active administrator in every camp before deleting your account.");
      }
      const runningExports = await tx.execute<{ id: string }>(sql`
        SELECT j.id FROM public.member_photo_export_jobs j JOIN public.profiles p
          ON p.org_id = j.org_id AND p.id = ANY(j.profile_ids)
        WHERE p.supabase_user_id = ${verifiedSupabaseUserId} AND j.status IN ('queued', 'processing')`);
      if (runningExports.length > 0) {
        throw new ConflictError(
          "A photo export containing your photos is still running. Wait for it to finish or ask a camp admin to cancel it, then retry deletion.",
        );
      }
      const rows = await tx.execute<Membership>(sql`
        SELECT p.id, p.org_id, p.email FROM public.profiles p
        WHERE p.supabase_user_id = ${verifiedSupabaseUserId} ORDER BY p.org_id, p.id FOR UPDATE`);
      await tx.execute(sql`INSERT INTO public.account_deletions (supabase_user_id, profile_ids)
        VALUES (${verifiedSupabaseUserId}, ARRAY(SELECT id FROM public.profiles WHERE supabase_user_id = ${verifiedSupabaseUserId})) ON CONFLICT (supabase_user_id) DO NOTHING`);
      return Array.from(rows);
    });
  } catch (error) {
    if (error instanceof ConflictError) throw error;
    logError(error, { action: "deleteOwnAccount/preflight" });
    throw new ConflictError("Account deletion is not complete. No cleanup was started. Retry or contact support.");
  }

  try {
    // Storage must go through the API, never DELETE FROM storage.objects (which leaks blobs).
    // Service uploads often have no owner_id: include strictly UUID-owned folder paths.
    const objects = await dbAdmin.execute<OwnedObject>(sql`
      SELECT bucket_id, name FROM storage.objects s WHERE
        ((s.owner_id = ${verifiedSupabaseUserId} OR s.owner = ${verifiedSupabaseUserId}::uuid) AND s.bucket_id NOT IN ('signed-pdfs', 'signature-images'))
        OR (s.bucket_id = 'photos' AND EXISTS (SELECT 1 FROM public.profiles p
          WHERE p.supabase_user_id = ${verifiedSupabaseUserId}
            AND (split_part(s.name, '/', 1) = p.id::text
              OR (split_part(s.name, '/', 1) = p.org_id::text AND split_part(s.name, '/', 2) = 'migration'
                AND split_part(s.name, '/', 3) = 'profiles' AND split_part(s.name, '/', 4) = p.id::text)
              OR s.name IN
              (p.id::text || '.jpg', p.id::text || '.jpeg', p.id::text || '.png', p.id::text || '.webp'))))
        OR (s.bucket_id = ${process.env.STORAGE_BUCKET || "documents"} AND
          split_part(s.name, '/', 1) = 'marketplace' AND split_part(s.name, '/', 2) = ${verifiedSupabaseUserId})
        OR (s.bucket_id = 'photo-exports' AND EXISTS (SELECT 1 FROM public.member_photo_export_jobs j
          JOIN public.profiles p ON p.org_id = j.org_id AND p.id = ANY(j.profile_ids)
          WHERE p.supabase_user_id = ${verifiedSupabaseUserId} AND j.storage_path = s.name))`);
    for (const object of objects) {
      const { error } = await service.storage.from(object.bucket_id).remove([object.name]);
      if (error) throw new Error(`Storage removal failed: ${error.message}`);
    }

    await dbAdmin.transaction(async (tx) => {
      await tx.execute(sql`SELECT set_config('playaos.deleting_account', ${verifiedSupabaseUserId}, true)`);
      // PERSONAL_TABLES deletes this account's member_camp_years rows.
      await flagLegacyMirrorWrite(tx);
      // Retained signed documents are camp records; detach any human Storage ownership
      // without deleting metadata rows/blobs so GoTrue can remove the Auth user.
      await tx.execute(sql`UPDATE storage.objects SET owner = NULL, owner_id = NULL
        WHERE (owner_id = ${verifiedSupabaseUserId} OR owner = ${verifiedSupabaseUserId}::uuid) AND bucket_id IN ('signed-pdfs', 'signature-images')`);
      for (const membership of memberships) {
        const { id, org_id: orgId, email } = membership;
        await tx.execute(sql`UPDATE public.member_photo_export_jobs SET status = 'failed', storage_path = NULL,
          error_message = 'Account deletion invalidated this export; generate a new export.',
          profile_ids = array_remove(profile_ids, ${id}::uuid)
          WHERE org_id = ${orgId} AND ${id}::uuid = ANY(profile_ids)`);
        await tx.execute(sql`UPDATE public.notification_log SET user_ids = array_remove(user_ids, ${id}::uuid)
          WHERE org_id = ${orgId} AND ${id}::uuid = ANY(user_ids)`);
        // Email retries carry independent content snapshots, so cancel them before scrubbing logs.
        await tx.execute(sql`DELETE FROM public.email_retries WHERE org_id = ${orgId} AND
          (email_log_id IN (SELECT id FROM public.email_logs WHERE user_id = ${id} AND org_id = ${orgId})
            OR (${email}::text IS NOT NULL AND lower(recipient_address) = lower(${email})))`);
        for (const [table, column] of PERSONAL_TABLES) {
          await tx.execute(sql`DELETE FROM public.${sql.identifier(table)}
            WHERE ${sql.identifier(column)} = ${id} AND org_id = ${orgId}`);
        }
        // Retain camp payment evidence while removing private work-weekend logistics.
        await tx.execute(sql`UPDATE public.summer_camp_rsvps SET notes = NULL, dietary_restrictions = NULL,
          nights_attending = '[]'::jsonb, is_day_trip_only = false
          WHERE org_id = ${orgId} AND user_id = ${id}`);
        await tx.execute(sql`UPDATE public.event_participations SET attendance_response = NULL, arrival_date = NULL,
          departure_date = NULL, dietary_restrictions = NULL WHERE org_id = ${orgId} AND profile_id = ${id}`);
        await tx.execute(sql`DELETE FROM public.camp_participation_details d USING public.event_participations p
          WHERE d.org_id = ${orgId} AND p.org_id = d.org_id AND p.event_id = d.event_id
            AND p.id = d.participation_id AND p.profile_id = ${id}`);
        await tx.execute(sql`DELETE FROM public.work_weekend_participation_details d USING public.event_participations p
          WHERE d.org_id = ${orgId} AND p.org_id = d.org_id AND p.event_id = d.event_id
            AND p.id = d.participation_id AND p.profile_id = ${id}`);
        await tx.execute(sql`DELETE FROM vault.secrets WHERE id IN
          (SELECT credentials_vault_id FROM public.admin_google_tokens WHERE user_id = ${id} AND org_id = ${orgId})
          AND id NOT IN (SELECT credentials_vault_id FROM public.org_google_connections WHERE credentials_vault_id IS NOT NULL)
          AND id NOT IN (SELECT credentials_vault_id FROM public.org_integrations WHERE credentials_vault_id IS NOT NULL)
          AND id NOT IN (SELECT credentials_vault_id FROM public.admin_google_tokens
            WHERE credentials_vault_id IS NOT NULL AND (user_id <> ${id} OR org_id <> ${orgId}))`);
        await tx.execute(sql`DELETE FROM public.admin_google_tokens WHERE user_id = ${id} AND org_id = ${orgId}`);
        await tx.execute(sql`UPDATE public.email_logs SET recipient_email = NULL, template_variables = NULL,
          subject = '[deleted account]', error = NULL WHERE user_id = ${id} AND org_id = ${orgId}`);
        await tx.execute(sql`UPDATE public.interviewers SET is_active = false, google_calendar_id = NULL,
          external_scheduling_url = NULL WHERE user_id = ${id} AND org_id = ${orgId}`);
        await tx.execute(
          sql`UPDATE public.tasks SET assignee_id = NULL WHERE assignee_id = ${id} AND org_id = ${orgId}`,
        );
        await tx.execute(sql`UPDATE public.checkin_log SET notes = NULL WHERE user_id = ${id} AND org_id = ${orgId}`);
        await tx.execute(
          sql`UPDATE public.member_groups SET leader_profile_id = NULL WHERE leader_profile_id = ${id} AND org_id = ${orgId}`,
        );
        await tx.execute(
          sql`UPDATE public.profile_edit_logs SET changes = '{}'::jsonb WHERE profile_id = ${id} AND org_id = ${orgId}`,
        );
        await tx.execute(
          sql`UPDATE public.security_events SET metadata = NULL WHERE profile_id = ${id} AND org_id = ${orgId}`,
        );
        await tx.execute(sql`UPDATE public.account_merge_logs SET merged_profile_email = NULL, details = NULL
          WHERE primary_profile_id = ${id} AND org_id = ${orgId}`);
        for (const table of ["application_notes", "application_messages", "application_scores"] as const) {
          await tx.execute(sql`DELETE FROM public.${sql.identifier(table)} WHERE org_id = ${orgId}
            AND application_id IN (SELECT id FROM public.applications WHERE user_id = ${id} AND org_id = ${orgId})`);
        }
        await tx.execute(sql`UPDATE public.application_audit_logs SET details = '{}'::jsonb WHERE org_id = ${orgId}
          AND application_id IN (SELECT id FROM public.applications WHERE user_id = ${id} AND org_id = ${orgId})`);
        await tx.execute(sql`DELETE FROM public.interview_booking_tokens WHERE org_id = ${orgId}
          AND application_id IN (SELECT id FROM public.applications WHERE user_id = ${id} AND org_id = ${orgId})`);
        await tx.execute(sql`UPDATE public.interview_bookings SET candidate_name = 'Deleted account',
          candidate_email = 'deleted@invalid.example', candidate_timezone = 'UTC', cancellation_reason = NULL,
          status = CASE WHEN status = 'confirmed' THEN 'cancelled' ELSE status END
          WHERE org_id = ${orgId} AND application_id IN
            (SELECT id FROM public.applications WHERE user_id = ${id} AND org_id = ${orgId})`);
        await tx.execute(sql`UPDATE public.applications SET why_join = NULL, burning_man_experience = NULL,
          interviewer_notes = '[]'::jsonb, rejection_reason = NULL, shelter_mates = NULL, build_skills = NULL,
          interview_red_flags = '[]'::jsonb, socials = NULL, custom_fields = '{}'::jsonb,
          commitment_values = '{}'::jsonb, tags = '{}'::text[] WHERE user_id = ${id} AND org_id = ${orgId}`);
        const assignments = Object.entries(TOMBSTONE).map(([key, value]) => {
          const column = profiles[key as keyof typeof TOMBSTONE];
          return sql`${sql.identifier(column.name)} = ${sql.param(value, column)}`;
        });
        await tx.execute(sql`UPDATE public.profiles SET ${sql.join(assignments, sql`, `)}, updated_at = now()
          WHERE id = ${id} AND org_id = ${orgId} AND supabase_user_id = ${verifiedSupabaseUserId}`);
      }
      // Explicit global identity removal covers the audited global-account FK tree:
      // personal items/bins/placements/status, catalog submissions/votes, listings/images/flags/replies,
      // personal API keys and template hides/source joins. SET NULL preserves other users' personal copies.
      await tx.execute(sql`DELETE FROM public.platform_staff WHERE supabase_user_id = ${verifiedSupabaseUserId}`);
      await tx.execute(sql`DELETE FROM public.global_accounts WHERE id = ${verifiedSupabaseUserId}`);
      // Publish this stage only with committed cleanup; Auth deletion finalizes it atomically.
      await tx.execute(sql`UPDATE public.account_deletions SET
        status = CASE WHEN NOT EXISTS (SELECT 1 FROM auth.users WHERE id = ${verifiedSupabaseUserId})
          THEN 'completed' ELSE 'auth_pending' END,
        completed_at = CASE WHEN NOT EXISTS (SELECT 1 FROM auth.users WHERE id = ${verifiedSupabaseUserId})
          THEN coalesce(completed_at, now()) ELSE completed_at END
        WHERE supabase_user_id = ${verifiedSupabaseUserId}`);
    });
  } catch (error) {
    logError(error, { action: "deleteOwnAccount/cleanup" });
    throw new ConflictError(
      "Account deletion is not complete. Some personal files may already be removed. Retry here; contact support if it continues.",
    );
  }

  // Separate committed DB cleanup avoids a deadlock with GoTrue's FK actions.
  try {
    const { error } = await service.auth.admin.deleteUser(verifiedSupabaseUserId);
    if (error) throw error;
  } catch (error) {
    logError(error, { action: "deleteOwnAccount/auth" });
    let completed = false;
    try {
      const rows = await dbAdmin.execute<{ completed: boolean }>(sql`SELECT status = 'completed' AS completed
        FROM public.account_deletions WHERE supabase_user_id = ${verifiedSupabaseUserId}`);
      completed = rows[0]?.completed === true;
    } catch (verificationError) {
      logError(verificationError, { action: "deleteOwnAccount/auth-verification" });
    }
    if (!completed)
      throw new ConflictError(
        "Personal data cleanup completed, but sign-in deletion could not be confirmed. Retry while signed in; completion is recorded automatically when sign-in removal commits.",
      );
  }
  return { deleted: true as const, membershipsRemoved: memberships.length };
}
