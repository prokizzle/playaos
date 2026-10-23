"use server";

import { invalidate } from "@/lib/cache";
import type { ImportRow } from "@/lib/csv/parse";
import { sendEmail } from "@/lib/email/client";
import { BulkImportWelcomeEmail } from "@/lib/email/templates/bulk-import-welcome";
import { ActionError, ConflictError, NotFoundError, ValidationError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import { logError } from "@/lib/errors/logger";
import type { Result } from "@/lib/errors/result";
import { adminMemberRoleInput, adminMemberStatusInput } from "@/lib/playaos/domains/admin-member-input";
import { INVITABLE_STATUSES, sanitizeInviteListEmail } from "@/lib/playaos/domains/invitation-format";
import { resolveBackend } from "@/lib/playaos/flag";
import { requirePlayaosAdmin } from "@/lib/playaos/request";
import { upsertCampYear } from "@/lib/queries/camp-years";
import { getProfileById, isNoRowForSingle, requireAdminProfile } from "@/lib/queries/profiles";
import { getEmailSendProps } from "@/lib/storyblok/email-content";
import { createServiceClient } from "@/lib/supabase/server";
import type { Database } from "@/types/database";

type InviteTargetProfile = Pick<
  Database["public"]["Tables"]["profiles"]["Row"],
  "id" | "name" | "email" | "invited_at" | "first_name" | "status"
>;

export async function validateImportEmails(emails: string[]): Promise<Result<{ duplicates: string[] }>> {
  return withErrorHandling(
    async () => {
      if (resolveBackend("members") === "playaos") {
        const result = await (await requirePlayaosAdmin()).members.adminImportOperation({
          action: "validate_emails",
          emails,
        });
        return { duplicates: result.duplicates ?? [] };
      }

      const user = await requireAuth();
      const supabase = createServiceClient();
      await requireAdminProfile(supabase, user.id);

      if (emails.length === 0) return { duplicates: [] };

      const { data, error } = await supabase.from("profiles").select("email").in("email", emails);

      if (error) throw new ActionError(error.message, "DATABASE");

      const duplicates = (data ?? []).map((row) => row.email as string);

      return { duplicates };
    },
    { action: "validateImportEmails" },
  );
}

export interface CreatedImportRow {
  row: ImportRow;
  userId: string;
}

export async function bulkCreateUsers(
  rows: ImportRow[],
): Promise<Result<{ created: number; failed: number; errors: string[]; createdRows: CreatedImportRow[] }>> {
  return withErrorHandling(
    async () => {
      if (resolveBackend("members") === "playaos") {
        const result = await (await requirePlayaosAdmin()).members.adminImportOperation({
          action: "import",
          year: new Date().getFullYear(),
          rows: rows.map((row) => ({
            firstName: row.first_name,
            lastName: row.last_name,
            name: row.name,
            email: row.email,
            phone: row.phone,
            playaName: row.playa_name,
            yearJoined: row.year_joined ? Number(row.year_joined) : undefined,
            attendingThisYear: row.attending_this_year,
            role: adminMemberRoleInput.parse(row.role),
            status: adminMemberStatusInput.parse(row.status),
          })),
        });
        invalidate.adminProfiles();
        return {
          created: result.created ?? 0,
          failed: result.failed ?? 0,
          errors: result.errors ?? [],
          createdRows: (result.createdRows ?? []).map((row) => ({ row: rows[row.index], userId: row.profileId })),
        };
      }

      const user = await requireAuth();
      const supabase = createServiceClient();
      await requireAdminProfile(supabase, user.id);

      let created = 0;
      let failed = 0;
      const errors: string[] = [];
      const createdRows: CreatedImportRow[] = [];

      for (const row of rows) {
        const { data: newUser, error: createError } = await supabase.auth.admin.createUser({
          email: row.email,
          email_confirm: true,
          user_metadata: { first_name: row.first_name, last_name: row.last_name, name: row.name },
        });

        if (createError || !newUser?.user) {
          failed++;
          errors.push(`${row.email}: ${createError?.message ?? "unknown error"}`);
          continue;
        }

        const { error: updateError } = await supabase
          .from("profiles")
          .update({
            first_name: row.first_name || undefined,
            last_name: row.last_name || undefined,
            phone: row.phone ?? null,
            playa_name: row.playa_name ?? null,
            role: row.role,
            status: row.status,
          })
          .eq("id", newUser.user.id);

        if (updateError) {
          logError(updateError, { action: "bulkCreateUsers.updateProfile", extra: { email: row.email } });
          errors.push(`${row.email}: profile update failed — ${updateError.message}`);
          failed++;
          const { error: deleteError } = await supabase.auth.admin.deleteUser(newUser.user.id);
          if (deleteError) {
            logError(deleteError, { action: "bulkCreateUsers.rollbackUser", extra: { email: row.email } });
          }
          continue;
        }

        if (row.attending_this_year !== undefined) {
          const attendanceResponse = row.attending_this_year ? "attending" : "not_attending";
          const { error: campYearError } = await upsertCampYear(supabase, newUser.user.id, new Date().getFullYear(), {
            attendance_response: attendanceResponse,
          });
          if (campYearError) {
            logError(campYearError, { action: "bulkCreateUsers.upsertCampYear", extra: { email: row.email } });
            errors.push(`${row.email}: created but failed to record attendance (${campYearError.message})`);
            failed++;
            const { error: deleteError } = await supabase.auth.admin.deleteUser(newUser.user.id);
            if (deleteError) {
              logError(deleteError, { action: "bulkCreateUsers.rollbackForCampYear", extra: { email: row.email } });
            }
            continue;
          }
        }

        created++;
        createdRows.push({ row, userId: newUser.user.id });
      }

      invalidate.adminProfiles();

      return { created, failed, errors, createdRows };
    },
    { action: "bulkCreateUsers" },
  );
}

/**
 * Send individual welcome emails to a specific set of imported rows.
 * Uses transactional sends (not a broadcast) so only the imported members
 * receive the email — not the entire Resend audience.
 */
export async function sendWelcomeEmails(
  createdRows: CreatedImportRow[],
): Promise<Result<{ sent: number; failed: number }>> {
  return withErrorHandling(
    async () => {
      if (resolveBackend("members") === "playaos") {
        const result = await (await requirePlayaosAdmin()).members.adminImportOperation({
          action: "welcome",
          profileIds: createdRows.map((row) => row.userId),
        });
        return { sent: result.sent ?? 0, failed: result.failed ?? 0 };
      }

      const user = await requireAuth();
      const supabase = createServiceClient();
      await requireAdminProfile(supabase, user.id);

      const sendProps = await getEmailSendProps(
        "bulk_import_welcome",
        { firstName: "Member" },
        { defaultSubject: "Welcome to the New Waffles & House Portal" },
      );

      let sent = 0;
      let failed = 0;

      for (const { row, userId } of createdRows) {
        const firstName = row.first_name || row.name.split(" ")[0] || "Member";

        const result = await sendEmail({
          to: row.email,
          subject: sendProps.subject,
          react: BulkImportWelcomeEmail({
            firstName,
            content: sendProps.templateContent,
            baseContent: sendProps.baseContent,
          }),
          memberId: userId,
          emailType: "bulk_import_welcome",
          templateVariables: { firstName },
        });

        if (result.success) {
          sent++;
        } else {
          failed++;
          logError(result.error ?? "Unknown error", {
            action: "sendWelcomeEmails",
            extra: { email: row.email },
          });
        }
      }

      return { sent, failed };
    },
    { action: "sendWelcomeEmails" },
  );
}

export async function getUninvitedCount(): Promise<Result<number>> {
  return withErrorHandling(async () => (await requirePlayaosAdmin()).invitations.countUninvited(), {
    action: "getUninvitedCount",
  });
}

export async function getUninvitedMembers(): Promise<Result<{ id: string; name: string; email: string }[]>> {
  return withErrorHandling(async () => (await requirePlayaosAdmin()).invitations.listUninvited(), {
    action: "getUninvitedMembers",
  });
}

export async function sendInviteBroadcast(): Promise<Result<{ sent: number; failed: number; skipped: number }>> {
  return withErrorHandling(
    async () => {
      if (resolveBackend("members") === "playaos") {
        const result = await (await requirePlayaosAdmin()).members.adminImportOperation({ action: "invite_broadcast" });
        invalidate.adminProfiles();
        return { sent: result.sent ?? 0, failed: result.failed ?? 0, skipped: result.skipped ?? 0 };
      }

      const user = await requireAuth();
      const supabase = createServiceClient();
      await requireAdminProfile(supabase, user.id);

      const { data: members, error: queryError } = await supabase
        .from("profiles")
        .select("id, name, email, first_name, last_name")
        .is("invited_at", null)
        .in("status", INVITABLE_STATUSES)
        .not("email", "is", null)
        .neq("email", "")
        .like("email", "%@%")
        .not("email", "like", "%@%@%");

      if (queryError) throw new ActionError(queryError.message, "DATABASE");
      if (!members || members.length === 0) return { sent: 0, failed: 0, skipped: 0 };

      const sendProps = await getEmailSendProps(
        "bulk_import_welcome",
        { firstName: "Member" },
        { defaultSubject: "Welcome to the New Waffles & House Portal" },
      );

      let sent = 0;
      let failed = 0;
      let skipped = 0;

      for (const member of members) {
        const email = sanitizeInviteListEmail(member.email as string | null);
        if (!email) {
          skipped++;
          continue;
        }
        const firstName =
          (typeof member.first_name === "string" && member.first_name.trim()
            ? member.first_name.trim()
            : ((member.name as string) ?? "").split(" ")[0]) || "Member";

        const { data: claimedRows, error: claimError } = await supabase
          .from("profiles")
          .update({ invited_at: new Date().toISOString() } as never)
          .eq("id", member.id)
          .is("invited_at", null)
          .select("id");

        if (claimError) {
          failed++;
          logError(claimError, { action: "sendInviteBroadcast.claimInvitedAt", extra: { memberId: member.id } });
          continue;
        }
        if (!claimedRows || claimedRows.length === 0) {
          skipped++;
          continue;
        }

        const result = await sendEmail({
          to: email,
          subject: sendProps.subject,
          react: BulkImportWelcomeEmail({
            firstName,
            content: sendProps.templateContent,
            baseContent: sendProps.baseContent,
          }),
          memberId: member.id,
          emailType: "bulk_import_welcome",
          templateVariables: { firstName },
        });

        if (result.success) {
          sent++;
        } else {
          failed++;
          logError(result.error ?? "Unknown error", {
            action: "sendInviteBroadcast.sendEmail",
            extra: { email: member.email, memberId: member.id },
          });
          const { error: rollbackError } = await supabase
            .from("profiles")
            .update({ invited_at: null } as never)
            .eq("id", member.id);
          if (rollbackError) {
            logError(rollbackError, {
              action: "sendInviteBroadcast.rollbackInvitedAt",
              extra: { memberId: member.id },
            });
          }
        }
      }

      invalidate.adminProfiles();

      return { sent, failed, skipped };
    },
    { action: "sendInviteBroadcast" },
  );
}

export async function sendInviteToMember(userId: string): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      if (resolveBackend("members") === "playaos") {
        await (await requirePlayaosAdmin()).members.adminImportOperation({
          action: "invite_existing",
          profileId: userId,
        });
        invalidate.adminProfiles();
        return;
      }

      const user = await requireAuth();
      const supabase = createServiceClient();
      await requireAdminProfile(supabase, user.id);

      const { data: profileRow, error: fetchError } = await getProfileById(
        supabase,
        userId,
        "id, name, email, invited_at, first_name, status",
      );

      if (fetchError) {
        if (isNoRowForSingle(fetchError)) throw new NotFoundError("Profile", userId);
        throw new ActionError(fetchError.message, "DATABASE");
      }
      if (!profileRow) throw new NotFoundError("Profile", userId);
      const profile = profileRow as unknown as InviteTargetProfile;
      if (!profile.status || !INVITABLE_STATUSES.includes(profile.status)) {
        throw new ConflictError("Member is not eligible for invites");
      }
      if (profile.invited_at) throw new ConflictError("Member has already been invited");

      const email = sanitizeInviteListEmail(profile.email as string | null);
      if (!email) throw new ValidationError("Invalid or missing email address");

      const firstName =
        (typeof profile.first_name === "string" && profile.first_name.trim()
          ? profile.first_name.trim()
          : ((profile.name as string) ?? "").split(" ")[0]) || "Member";

      const sendProps = await getEmailSendProps(
        "bulk_import_welcome",
        { firstName },
        { defaultSubject: "Welcome to the New Waffles & House Portal" },
      );

      const { data: updatedRows, error: updateError } = await supabase
        .from("profiles")
        .update({ invited_at: new Date().toISOString() } as never)
        .eq("id", userId)
        .is("invited_at", null)
        .select("id");

      if (updateError) throw new ActionError(updateError.message, "DATABASE");
      if (!updatedRows || updatedRows.length === 0) throw new ConflictError("Member has already been invited");

      const result = await sendEmail({
        to: email,
        subject: sendProps.subject,
        react: BulkImportWelcomeEmail({
          firstName,
          content: sendProps.templateContent,
          baseContent: sendProps.baseContent,
        }),
        memberId: profile.id,
        emailType: "bulk_import_welcome",
        templateVariables: { firstName },
      });

      if (!result.success) {
        const { error: rollbackError } = await supabase
          .from("profiles")
          .update({ invited_at: null } as never)
          .eq("id", userId);
        if (rollbackError) {
          logError(rollbackError, { action: "sendInviteToMember.rollbackInvitedAt", extra: { userId } });
        }
        throw new ActionError(result.error ?? "Email send failed", "UNKNOWN");
      }

      invalidate.adminProfiles();
    },
    { action: "sendInviteToMember", extra: { userId } },
  );
}
