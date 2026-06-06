import type { DbSchema } from "@playa-os/db/client";
import { profiles, shiftSignups, shifts } from "@playa-os/db/schema";
import { and, eq, inArray, type SQL } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

import { sendEmail } from "../email/client";
import { BroadcastEmail } from "../email/templates/broadcast";

export interface AnnouncementRecipient {
  id: string;
  name: string | null;
  email: string;
  firstName: string;
}

export interface AnnouncementFilters {
  role?: string;
  status?: string;
  shiftTypeId?: string;
}

export interface SendAnnouncementInput {
  subject: string;
  body: string;
  filters?: AnnouncementFilters;
  dryRun?: boolean;
}

export interface SendAnnouncementResult {
  sent: number;
  recipients: { name: string | null; email: string }[];
}

/**
 * Resolve the set of announcement recipients for an org, optionally filtered by
 * role, status, and/or shift type signup.
 */
export async function getAnnouncementRecipients(
  client: PostgresJsDatabase<DbSchema>,
  orgId: string,
  filters?: AnnouncementFilters,
): Promise<AnnouncementRecipient[]> {
  const conditions: SQL[] = [eq(profiles.orgId, orgId)];

  if (filters?.role) {
    conditions.push(eq(profiles.role, filters.role));
  }
  if (filters?.status) {
    conditions.push(eq(profiles.status, filters.status));
  }

  // When a shift type filter is supplied, scope to members who have signed up
  // for at least one shift of that type (active signups only — status = 'signed_up').
  if (filters?.shiftTypeId) {
    const signedUpProfileIds = client
      .select({ userId: shiftSignups.userId })
      .from(shiftSignups)
      .innerJoin(shifts, and(eq(shifts.id, shiftSignups.shiftId), eq(shifts.orgId, orgId)))
      .where(
        and(
          eq(shiftSignups.orgId, orgId),
          eq(shifts.shiftTypeId, filters.shiftTypeId),
          eq(shiftSignups.status, "signed_up"),
        ),
      );

    const ids = await signedUpProfileIds;
    if (ids.length === 0) return [];
    conditions.push(
      inArray(
        profiles.id,
        ids.map((r: { userId: string }) => r.userId),
      ),
    );
  }

  const rows = await client.query.profiles.findMany({
    columns: { id: true, name: true, email: true, firstName: true },
    where: and(...conditions),
  });

  return rows.filter((r: { email: string | null }): r is AnnouncementRecipient => !!r.email);
}

/**
 * Send an announcement email to all matching recipients in an org.
 * When `dryRun` is true, returns the recipient list without sending.
 */
export async function sendAnnouncement(
  client: PostgresJsDatabase<DbSchema>,
  orgId: string,
  input: SendAnnouncementInput,
): Promise<SendAnnouncementResult> {
  const recipients = await getAnnouncementRecipients(client, orgId, input.filters);

  if (input.dryRun || recipients.length === 0) {
    return {
      sent: 0,
      recipients: recipients.map((r) => ({ name: r.name, email: r.email })),
    };
  }

  let sent = 0;
  for (const recipient of recipients) {
    const result = await sendEmail({
      to: recipient.email,
      subject: input.subject,
      react: BroadcastEmail({
        firstName: recipient.firstName || recipient.name || "",
        subject: input.subject,
        body: input.body,
      }),
      memberId: recipient.id,
      emailType: "announcement",
      orgId,
    });
    if (result.success) sent++;
  }

  return {
    sent,
    recipients: recipients.map((r) => ({ name: r.name, email: r.email })),
  };
}
