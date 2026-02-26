"use server";

import { headers } from "next/headers";

import { render } from "@react-email/components";
import { z } from "zod";

import { EVENTS, track } from "@/lib/analytics";
import { invalidate } from "@/lib/cache";
import { requires } from "@/lib/contracts";
import { EMAIL_PREVIEW_TEMPLATES } from "@/lib/email/preview-config";
import type { EmailPreviewId } from "@/lib/email/preview-metadata";
import { createAndSendBroadcast, createAudienceWithContacts } from "@/lib/email/resend-broadcasts";
import { setupResendContactSync, syncAllContacts } from "@/lib/email/resend-contacts";
import { syncTemplatesToResend } from "@/lib/email/sync-templates";
import { BroadcastEmail } from "@/lib/email/templates/broadcast";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import { logError } from "@/lib/errors/logger";
import { getProfileById, listProfiles, PROFILE_FIELDS } from "@/lib/queries";
import { getEmailSendProps } from "@/lib/storyblok/email-content";
import { createClient, createServiceClient } from "@/lib/supabase/server";

const filterCriteriaSchema = z.object({
  status: z.array(z.string()).optional(),
  paymentStatus: z.array(z.string()).optional(),
  isAttending: z.boolean().optional(),
  isBuildWeek: z.boolean().optional(),
  tagIds: z.array(z.string()).optional(),
  roles: z.array(z.string()).optional(),
  memberIds: z.array(z.string()).optional(),
});

export type FilterCriteria = z.infer<typeof filterCriteriaSchema>;

type EmailRecipient = { id: string; name: string | null; email: string };

export async function getFilteredRecipients(criteria: FilterCriteria) {
  const supabase = await createClient();

  // If specific member IDs are provided, fetch just those
  if (criteria.memberIds?.length) {
    const { data, error } = await supabase
      .from("profiles")
      .select(PROFILE_FIELDS.forEmail)
      .in("id", criteria.memberIds);
    if (error) throw error;
    return (data || []) as unknown as EmailRecipient[];
  }

  // If filtering by tags, get user IDs from tag assignments first
  let tagUserIds: string[] | null = null;
  if (criteria.tagIds?.length) {
    const { data: assignments, error: tagError } = await supabase
      .from("member_tag_assignments")
      .select("user_id")
      .in("tag_id", criteria.tagIds);
    if (tagError) throw tagError;
    tagUserIds = [...new Set((assignments || []).map((a: { user_id: string }) => a.user_id))];
    if (tagUserIds.length === 0) return [];
  }

  // If filtering by year-scoped fields, get user IDs from member_camp_years first
  const currentYear = new Date().getFullYear();
  let campYearUserIds: string[] | null = null;
  if (criteria.isAttending !== undefined || criteria.isBuildWeek !== undefined) {
    let cyQuery = supabase.from("member_camp_years").select("user_id").eq("year", currentYear);

    if (criteria.isBuildWeek !== undefined) {
      cyQuery = cyQuery.eq("is_build_week", criteria.isBuildWeek);
    }

    if (criteria.isAttending !== undefined) {
      cyQuery = cyQuery.eq("attendance_response", "attending");
    }

    const { data: cyData, error: cyError } = await cyQuery;
    if (cyError) throw cyError;
    campYearUserIds = [...new Set((cyData || []).map((r: { user_id: string }) => r.user_id))];

    // isAttending=true means they are marked as attending this year; isAttending=false will exclude them later
    if (criteria.isAttending === false) {
      // Not attending = profile IDs NOT in the attending set — handled below via exclusion
    } else if (campYearUserIds.length === 0) {
      return [];
    }
  }

  let query = listProfiles(supabase, {}, PROFILE_FIELDS.forEmail);

  if (criteria.status?.length) {
    query = query.in("status", criteria.status);
  }

  if (criteria.roles?.length) {
    query = query.in("role", criteria.roles);
  }

  // Apply year-scoped user ID filter
  if (campYearUserIds !== null) {
    if (criteria.isAttending === false) {
      // Not attending: exclude members who are marked as attending this year
      // Supabase doesn't support NOT IN, so we fetch all and filter client-side
    } else {
      query = query.in("id", campYearUserIds);
    }
  }

  // Intersect with tag-filtered user IDs
  if (tagUserIds) {
    query = query.in("id", tagUserIds);
  }

  const { data, error } = await query;

  if (error) throw error;
  let recipients = (data || []) as unknown as EmailRecipient[];

  // Client-side exclusion for isAttending=false (no server-side NOT IN)
  if (criteria.isAttending === false && campYearUserIds !== null) {
    const attendingSet = new Set(campYearUserIds);
    recipients = recipients.filter((r) => !attendingSet.has(r.id));
  }

  return recipients;
}

export async function sendBroadcast(formData: FormData) {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Not authenticated" };

  // Profile id = auth user id
  const { data: admin } = (await getProfileById(supabase, user.id, "id")) as { data: { id: string } | null };

  if (!admin) return { error: "Admin not found" };

  const subject = formData.get("subject") as string;
  const body = formData.get("body") as string;
  const filterJson = formData.get("filter") as string;
  const filter = filterJson ? filterCriteriaSchema.parse(JSON.parse(filterJson)) : {};

  // Get recipients
  const recipients = await getFilteredRecipients(filter);

  if (recipients.length === 0) {
    return { error: "No recipients match the filter criteria" };
  }

  const year = new Date().getFullYear();

  // Check if body contains HTML (from rich text editor)
  const isHtml = /<[^>]+>/.test(body);

  // Create broadcast record
  const { data: broadcast, error: broadcastError } = await supabase
    .from("email_broadcasts")
    .insert({
      subject,
      body: isHtml ? "" : body, // Plain text version (empty if HTML)
      body_html: isHtml ? body : null, // HTML version
      filter_criteria: filter,
      filters: filter, // New column name
      sent_by: admin.id,
      recipient_count: recipients.length,
      year,
    })
    .select()
    .single();

  if (broadcastError) return { error: broadcastError.message };

  // Create recipient records for tracking
  const recipientRecords = recipients.map((r) => ({
    broadcast_id: broadcast.id,
    user_id: r.id,
    email: r.email,
    sent_at: new Date().toISOString(),
  }));

  await supabase.from("email_broadcast_recipients").insert(recipientRecords);

  // Create Resend audience and add contacts
  const contacts = recipients.map((r) => ({
    email: r.email,
    firstName: (r as unknown as { first_name?: string }).first_name || r.name?.split(" ")[0] || "",
  }));

  try {
    const { audienceId } = await createAudienceWithContacts(
      `Broadcast ${broadcast.id.slice(0, 8)} — ${subject.slice(0, 30)}`,
      contacts,
    );

    // Render email template to HTML with Resend merge tag for personalization
    const sendProps = await getEmailSendProps(
      "broadcast",
      { firstName: "{{first_name}}", subject, body },
      { defaultSubject: subject },
    );
    const html = await render(
      BroadcastEmail({
        firstName: "{{first_name}}",
        subject,
        body,
        content: sendProps.templateContent,
        baseContent: sendProps.baseContent,
      }),
    );

    await createAndSendBroadcast({
      audienceId,
      subject,
      html,
    });
  } catch (error) {
    logError(error, { action: "sendBroadcast.resend" });
    // Update broadcast record to indicate failure
    await supabase.from("email_broadcasts").update({ sent_at: null }).eq("id", broadcast.id);

    invalidate.adminEmail();
    return {
      error: error instanceof Error ? error.message : "Failed to send broadcast",
    };
  }

  // Update broadcast with sent timestamp
  await supabase.from("email_broadcasts").update({ sent_at: new Date().toISOString() }).eq("id", broadcast.id);

  invalidate.adminEmail();

  track(user.id, EVENTS.BROADCAST_SENT, { recipientCount: recipients.length, subject });

  return {
    success: true,
    sent: recipients.length,
    failed: 0,
    total: recipients.length,
  };
}

export type BroadcastTag = { id: string; name: string; color: string; memberCount: number };
export type BroadcastMember = { id: string; name: string | null; email: string };

/**
 * Get all tags with member counts for the recipient picker.
 */
export async function getAvailableTags(): Promise<BroadcastTag[]> {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("member_tags")
    .select("id, name, color, member_tag_assignments(count)")
    .order("name");

  if (error) throw error;

  return (
    (data as unknown as Array<{
      id: string;
      name: string;
      color: string;
      member_tag_assignments: Array<{ count: number }>;
    }>) || []
  ).map((t) => ({
    id: t.id,
    name: t.name,
    color: t.color,
    memberCount: t.member_tag_assignments?.[0]?.count ?? 0,
  }));
}

/**
 * Search members by name for the individual recipient picker.
 */
export async function searchMembers(query: string): Promise<BroadcastMember[]> {
  const supabase = await createClient();

  let q = supabase
    .from("profiles")
    .select("id, name, email")
    .in("status", ["active", "approved"])
    .order("name")
    .limit(20);

  if (query.trim()) {
    q = q.ilike("name", `%${query.trim()}%`);
  }

  const { data, error } = await q;

  if (error) throw error;
  return (data || []) as unknown as BroadcastMember[];
}

/**
 * Get counts for each broadcast segment by querying Supabase directly (fast, free, always accurate).
 * Returns null for segments that require complex cross-table queries or where a query failed.
 */
export async function getSegmentCounts() {
  return withErrorHandling(
    async () => {
      await requireAuth();
      const supabase = createServiceClient();
      const currentYear = new Date().getFullYear();

      const results = await Promise.all([
        supabase.from("member_dues_status").select("*", { count: "exact", head: true }).eq("has_paid_base_dues", false),
        supabase
          .from("member_dues_status")
          .select("*", { count: "exact", head: true })
          .eq("owns_rv_shelter", true)
          .eq("has_paid_rv_dues", false),
        supabase.from("profiles").select("*", { count: "exact", head: true }).in("role", ["admin", "super_admin"]),
        supabase.from("profiles").select("*", { count: "exact", head: true }).eq("status", "active"),
        supabase
          .from("member_camp_years")
          .select("*", { count: "exact", head: true })
          .eq("year", currentYear)
          .eq("is_build_week", true),
        supabase
          .from("member_camp_years")
          .select("*", { count: "exact", head: true })
          .eq("year", currentYear)
          .is("ticket_status", null),
        supabase
          .from("summer_camp_rsvps")
          .select("*", { count: "exact", head: true })
          .eq("status", "confirmed")
          .eq("year", currentYear),
      ]);

      // Log and null-out any failed queries so the UI shows "—" instead of a misleading 0
      const counts = results.map((r) => {
        if (r.error) {
          logError(r.error?.message || r.error, { action: "getSegmentCounts" });
          return null;
        }
        return r.count ?? 0;
      });

      const [unpaidDues, rvFeesOwed, admins, allMembers, attendingBuildWeek, needsTicket, attendingSummerCamp] = counts;

      return {
        unpaidDues,
        rvFeesOwed,
        admins,
        allMembers,
        hasntLoggedIn: null,
        outstandingRsvp: null,
        needsTicket,
        attendingBuildWeek,
        attendingSummerCamp,
        hasUnsignedDocuments: null,
      } satisfies import("@/types/segments").SegmentCounts;
    },
    { action: "getSegmentCounts" },
  );
}

/**
 * Send a broadcast targeting a Resend segment.
 */
export async function sendSegmentBroadcast(formData: FormData) {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Not authenticated" };

  const { data: admin } = (await getProfileById(supabase, user.id, "id")) as { data: { id: string } | null };
  if (!admin) return { error: "Admin not found" };

  const subject = formData.get("subject") as string;
  const body = formData.get("body") as string;
  const segmentKey = formData.get("segmentKey") as string;

  if (!subject || !body || !segmentKey) {
    return { error: "Subject, body, and segment are required" };
  }

  const { SEGMENT_ENV_MAP, SEGMENT_KEYS } = await import("@/types/segments");

  if (!SEGMENT_KEYS.includes(segmentKey as never)) {
    return { error: `Invalid segment key: "${segmentKey}"` };
  }

  const segmentId = SEGMENT_ENV_MAP[segmentKey as (typeof SEGMENT_KEYS)[number]];
  if (!segmentId) {
    return { error: `Segment "${segmentKey}" is not configured. Run contact sync setup first.` };
  }

  try {
    const { enqueueResend, getResend } = await import("@/lib/email/resend-client");
    const resend = getResend();

    const FROM_EMAIL = process.env.EMAIL_FROM || "noreply@wafflecamp.com";
    const FROM_NAME = process.env.EMAIL_FROM_NAME || "Waffles & House";
    const REPLY_TO = process.env.BROADCAST_REPLY_TO || "info@wafflecamp.com";

    const html = await render(
      BroadcastEmail({
        firstName: "{{first_name}}",
        subject,
        body,
      }),
    );

    const { data: broadcast, error: createError } = await enqueueResend(() =>
      resend.broadcasts.create({
        segmentId,
        from: `${FROM_NAME} <${FROM_EMAIL}>`,
        replyTo: REPLY_TO,
        subject,
        html,
      }),
    );

    if (createError || !broadcast) {
      return { error: `Failed to create broadcast: ${createError?.message ?? "unknown error"}` };
    }

    const { error: sendError } = await enqueueResend(() => resend.broadcasts.send(broadcast.id));
    if (sendError) {
      return { error: `Failed to send broadcast: ${sendError.message}` };
    }

    invalidate.adminEmail();
    track(user.id, EVENTS.SEGMENT_BROADCAST_SENT, { segmentKey, subject });
    return { success: true };
  } catch (error) {
    logError(error, { action: "sendSegmentBroadcast" });
    return { error: error instanceof Error ? error.message : "Failed to send segment broadcast" };
  }
}

/**
 * Admin bulk sync all contacts to Resend. Requires super_admin.
 */
export async function triggerContactSync() {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();

      const supabase = createServiceClient();
      const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();
      requires(profile?.role === "super_admin", "Super admin access required");

      return await syncAllContacts();
    },
    { action: "triggerContactSync" },
  );
}

/**
 * One-time setup: create contact properties and segments in Resend. Requires super_admin.
 */
export async function setupContactSync() {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();

      const supabase = createServiceClient();
      const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();
      requires(profile?.role === "super_admin", "Super admin access required");

      return await setupResendContactSync();
    },
    { action: "setupContactSync" },
  );
}

/**
 * Renders an email template to HTML for preview. Used by the template preview page.
 * Only call from admin context (templates page is under admin layout).
 */
export async function getEmailPreviewHtml(templateId: EmailPreviewId): Promise<string | null> {
  const template = EMAIL_PREVIEW_TEMPLATES.find((t) => t.id === templateId);
  if (!template) return null;
  const html = await render(template.getElement());
  return html;
}

export interface CmsPreviewResult {
  html: string;
  cmsAvailable: boolean;
  storyId: number | null;
  templateContent: import("@/lib/storyblok/email-content").EmailTemplateContent | null;
  baseContent: import("@/lib/storyblok/email-content").EmailBaseContent;
}

/**
 * Render email preview with CMS draft content. Used by the preview/[templateId] route.
 * Falls back to hardcoded template rendering when CMS content is unavailable.
 *
 * Accessible to authenticated admins OR validated Storyblok Visual Editor previews
 * (the x-storyblok-preview header is set by middleware after cryptographic validation).
 */
export async function getEmailCmsPreview(templateId: EmailPreviewId): Promise<CmsPreviewResult | null> {
  // Allow access for authenticated admins or validated Storyblok preview requests
  const headerList = await headers();
  const isStoryblokPreview = headerList.get("x-storyblok-preview") === "1";
  if (!isStoryblokPreview) {
    await requireAuth();
  }

  const template = EMAIL_PREVIEW_TEMPLATES.find((t) => t.id === templateId);
  if (!template) return null;

  const { fetchEmailBaseContent, fetchEmailTemplateDraft } = await import("@/lib/storyblok/email-content");

  // Fetch base and template content in parallel (single API call per story)
  const [baseContent, templateDraft] = await Promise.all([
    fetchEmailBaseContent("draft"),
    fetchEmailTemplateDraft(templateId),
  ]);

  const html = await render(template.getElement({ baseContent }));

  return {
    html,
    cmsAvailable: templateDraft !== null,
    storyId: templateDraft?.storyId ?? null,
    templateContent: templateDraft?.content ?? null,
    baseContent,
  };
}

/**
 * Sync all email templates to Resend dashboard as reference copies.
 * Requires super_admin role.
 */
export async function syncEmailTemplates() {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();

      const supabase = createServiceClient();
      const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();
      requires(profile?.role === "super_admin", "Super admin access required");

      return await syncTemplatesToResend();
    },
    { action: "syncEmailTemplates" },
  );
}
