import { dbAdmin } from "@playa-os/db/client";
import { runWithOrgLock } from "@playa-os/db/org-lock";
import { checkPlanLimit } from "@playa-os/db/plan-limits";
import { isActiveAdminProfileStatus, isActiveProfileStatus } from "@playa-os/db/profile-status";
import { campYears, organizations, profiles } from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { createServiceClient } from "@playa-os/portal-infra/supabase/server";
import { orgOrigin } from "@playa-os/shared";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";

import { sendEmail } from "../email/client";
import { getEmailSendProps } from "../email/email-content";
import { BulkImportWelcomeEmail } from "../email/templates/bulk-import-welcome";
import { writeParticipation } from "../participation/write";
import { matchGlobalAccountByEmail } from "./account-by-email";
import { AdminMemberError, hasSuperCapability, requireFullAdmin } from "./admin-member-permissions";
import type { AdminMemberActor } from "./admin-operations";
import {
  type adminInviteMemberSchema,
  adminMemberRoleSchema,
  adminMemberStatusSchema,
} from "./admin-operations-schema";

export const adminImportRowSchema = z
  .object({
    firstName: z.string().trim().min(1).max(200),
    lastName: z.string().trim().max(200),
    name: z.string().optional(),
    email: z.string().email(),
    phone: z.string().nullable().optional(),
    playaName: z.string().nullable().optional(),
    yearJoined: z.number().int().nullable().optional(),
    attendingThisYear: z.boolean().optional(),
    role: adminMemberRoleSchema,
    status: adminMemberStatusSchema,
  })
  .strict();
export const adminImportOperationSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("validate_emails"), emails: z.array(z.string().email()).max(1000) }).strict(),
  z
    .object({ action: z.literal("import"), rows: z.array(adminImportRowSchema).max(1000), year: z.number().int() })
    .strict(),
  z.object({ action: z.literal("welcome"), profileIds: z.array(z.string().uuid()).max(1000) }).strict(),
  z.object({ action: z.literal("invite_broadcast") }).strict(),
  z.object({ action: z.literal("invite_existing"), profileId: z.string().uuid() }).strict(),
]);
export type AdminImportOperation = z.infer<typeof adminImportOperationSchema>;
export interface AdminImportResult {
  duplicates?: string[];
  created?: number;
  failed?: number;
  errors?: string[];
  createdRows?: Array<{ index: number; profileId: string }>;
  sent?: number;
  skipped?: number;
}

export async function createAdminMember(
  actor: AdminMemberActor,
  input: z.infer<typeof adminInviteMemberSchema>,
  extra?: { playaName?: string | null; yearJoined?: number | null; attendingThisYear?: boolean; year: number },
) {
  const profileId = await runWithOrgLock(actor.orgId, async (tx) => {
    const caller = await tx.query.profiles.findFirst({
      where: and(eq(profiles.id, actor.profileId), eq(profiles.orgId, actor.orgId)),
    });
    requireFullAdmin(caller);
    if (!caller) throw new AdminMemberError("forbidden", "Admin not found");
    if (["admin", "super_admin"].includes(input.role) && !hasSuperCapability(caller))
      throw new AdminMemberError("forbidden", "Only a super admin can create admin access");
    const email = input.email.trim().toLowerCase();
    const existing = await tx.query.profiles.findFirst({
      where: and(eq(profiles.orgId, actor.orgId), eq(profiles.email, email)),
    });
    if (existing) throw new AdminMemberError("conflict", "A camp member with this email already exists");
    if (extra?.attendingThisYear !== undefined) {
      const year = await tx.query.campYears.findFirst({
        where: and(eq(campYears.orgId, actor.orgId), eq(campYears.year, extra.year)),
      });
      if (!year) throw new AdminMemberError("validation", "Camp year not found");
    }
    if (isActiveProfileStatus(input.status)) await checkPlanLimit(actor.orgId, "members", tx);
    if (["admin", "super_admin"].includes(input.role) && isActiveAdminProfileStatus(input.status))
      await checkPlanLimit(actor.orgId, "admins", tx);
    const account = await matchGlobalAccountByEmail(tx, email);
    if (account.kind === "ambiguous") throw new AdminMemberError("conflict", "Email matches multiple auth accounts");
    let supabaseUserId = account.kind === "match" ? account.row.id : null;
    if (!supabaseUserId) {
      const result = await createServiceClient().auth.admin.createUser({
        email,
        email_confirm: true,
        user_metadata: {
          first_name: input.firstName,
          last_name: input.lastName,
          name: `${input.firstName} ${input.lastName}`.trim(),
        },
      });
      if (result.error || !result.data.user)
        throw new AdminMemberError("conflict", result.error?.message ?? "Unable to create auth account");
      supabaseUserId = result.data.user.id;
    }
    // Auth accounts are global. Never compensate a local failure by deleting a possibly shared account.
    const id = crypto.randomUUID();
    await tx.insert(profiles).values({
      id,
      orgId: actor.orgId,
      supabaseUserId,
      firstName: input.firstName,
      lastName: input.lastName,
      email,
      phone: input.phone ?? null,
      role: input.role,
      status: input.status,
      referralCode: crypto.randomUUID().replaceAll("-", "").slice(0, 12),
      ...(input.virginBurner !== undefined ? { burningManBefore: !input.virginBurner } : {}),
      ...(extra?.playaName !== undefined ? { playaName: extra.playaName } : {}),
      ...(extra?.yearJoined !== undefined ? { yearJoined: extra.yearJoined } : {}),
    });
    // Admin import writes the annual row for the import's year (playa-0i3qp.25, .11.5.3). `create: false`
    // never creates an event participation, and this profile was just inserted, so it has none for
    // the writer to mirror onto: the import stays annual-only.
    if (extra?.attendingThisYear !== undefined)
      await writeParticipation(
        tx,
        { orgId: actor.orgId, profileId: id, scope: { year: extra.year } },
        { attendanceResponse: extra.attendingThisYear ? "attending" : "not_attending" },
        { create: false },
      );
    return id;
  });
  if (input.sendInvite) {
    try {
      await sendAdminWelcome(actor.orgId, profileId, false);
    } catch {
      throw new AdminMemberError(
        "conflict",
        `Member created (${profileId}), but invitation delivery failed. Retry the existing member invitation.`,
      );
    }
  }
  return profileId;
}

async function sendAdminWelcome(
  orgId: string,
  profileId: string,
  requireInvitable: boolean,
): Promise<"sent" | "skipped"> {
  const claimedAt = new Date().toISOString();
  const [target] = await dbAdmin
    .update(profiles)
    .set({ invitedAt: claimedAt })
    .where(
      and(
        eq(profiles.orgId, orgId),
        eq(profiles.id, profileId),
        isNull(profiles.invitedAt),
        requireInvitable ? inArray(profiles.status, ["active", "registered"]) : undefined,
        eq(profiles.isTestAccount, false),
      ),
    )
    .returning();
  if (!target) return "skipped";
  try {
    if (!target.email) throw new AdminMemberError("validation", "Member has no email");
    const org = await dbAdmin.query.organizations.findFirst({ where: eq(organizations.id, orgId) });
    if (!org) throw new AdminMemberError("not_found", "Camp not found");
    const props = await getEmailSendProps(
      "bulk_import_welcome",
      { firstName: target.firstName },
      { defaultSubject: `Welcome to ${org.name}`, orgId },
    );
    const origin = org.customDomain && org.customDomainVerifiedAt ? `https://${org.customDomain}` : orgOrigin(org.slug);
    const result = await sendEmail({
      orgId,
      memberId: target.id,
      to: target.email,
      subject: props.subject,
      emailType: "bulk_import_welcome",
      templateVariables: { firstName: target.firstName },
      react: BulkImportWelcomeEmail({
        firstName: target.firstName,
        content: props.templateContent,
        baseContent: { ...props.baseContent, footerUrl: origin },
      }),
    });
    if (!result.success) throw new Error(result.error ?? "Invitation delivery failed");
    return "sent";
  } catch (error) {
    await dbAdmin
      .update(profiles)
      .set({ invitedAt: null })
      .where(and(eq(profiles.orgId, orgId), eq(profiles.id, profileId), eq(profiles.invitedAt, claimedAt)));
    throw error;
  }
}
export async function runAdminImportOperation(
  actor: AdminMemberActor,
  raw: AdminImportOperation,
): Promise<AdminImportResult> {
  const input = adminImportOperationSchema.parse(raw);
  const caller = await dbAdmin.query.profiles.findFirst({
    where: and(eq(profiles.id, actor.profileId), eq(profiles.orgId, actor.orgId)),
  });
  requireFullAdmin(caller);
  if (input.action === "validate_emails") {
    if (!input.emails.length) return { duplicates: [] };
    const rows = await dbAdmin
      .select({ email: profiles.email })
      .from(profiles)
      .where(and(eq(profiles.orgId, actor.orgId), inArray(profiles.email, input.emails)));
    return { duplicates: rows.flatMap((row) => (row.email ? [row.email] : [])) };
  }
  if (input.action === "import") {
    const createdRows: Array<{ index: number; profileId: string }> = [];
    const errors: string[] = [];
    for (const [index, row] of input.rows.entries()) {
      try {
        createdRows.push({ index, profileId: await createAdminMember(actor, row, { ...row, year: input.year }) });
      } catch (error) {
        errors.push(`${row.email}: ${error instanceof Error ? error.message : "Import failed"}`);
      }
    }
    return { created: createdRows.length, failed: errors.length, errors, createdRows };
  }
  const ids =
    input.action === "welcome"
      ? [...new Set(input.profileIds)]
      : input.action === "invite_existing"
        ? [input.profileId]
        : (
            await dbAdmin
              .select({ id: profiles.id })
              .from(profiles)
              .where(
                and(
                  eq(profiles.orgId, actor.orgId),
                  inArray(profiles.status, ["active", "registered"]),
                  isNull(profiles.invitedAt),
                  eq(profiles.isTestAccount, false),
                ),
              )
          ).map((row) => row.id);
  let sent = 0,
    failed = 0,
    skipped = 0;
  for (const id of ids) {
    try {
      if ((await sendAdminWelcome(actor.orgId, id, input.action !== "welcome")) === "sent") sent++;
      else skipped++;
    } catch (error) {
      failed++;
      logError(error, { action: "adminMemberInvite", extra: { orgId: actor.orgId, profileId: id } });
    }
  }
  if (input.action === "invite_existing" && (failed || skipped))
    throw new AdminMemberError(
      failed ? "validation" : "conflict",
      failed ? "Invitation delivery failed" : "Member unavailable or already invited",
    );
  return { sent, failed, skipped };
}
