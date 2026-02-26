"use server";

import { invalidate } from "@/lib/cache";
import { sendEmail } from "@/lib/email/client";
import { ApplicationMessage } from "@/lib/email/templates/application-message";
import { logError } from "@/lib/errors/logger";
import { fetchEmailBaseContent } from "@/lib/storyblok/email-content";
import { createClient, createServiceClient } from "@/lib/supabase/server";

const INBOUND_DOMAIN = process.env.RESEND_INBOUND_DOMAIN || "inbound.wafflecamp.com";

export async function sendApplicationMessage(applicationId: string, subject: string, body: string) {
  const authClient = await createClient();
  const {
    data: { user },
  } = await authClient.auth.getUser();

  if (!user) {
    return { error: "Not authenticated" };
  }

  const supabase = createServiceClient();

  // Get application and profile info
  const { data: application, error: appError } = await supabase
    .from("applications")
    .select("id, user_id, profile:profiles!applications_user_id_fkey(name, email)")
    .eq("id", applicationId)
    .single();

  if (appError || !application) {
    return { error: "Application not found" };
  }

  const profile = application.profile as { name: string; email: string } | null;
  if (!profile?.email) {
    return { error: "Applicant email not found" };
  }

  // Generate unique reply-to address for this application
  const replyTo = `reply-${applicationId}@${INBOUND_DOMAIN}`;

  const baseContent = await fetchEmailBaseContent("published");

  // Send the email (subject/body are admin-written; header/footer from CMS when available)
  const result = await sendEmail({
    to: profile.email,
    subject,
    react: ApplicationMessage({
      applicantName: profile.name || "Applicant",
      subject,
      body,
      baseContent,
    }),
    memberId: application.user_id,
    emailType: "application_message",
    replyTo,
  });

  if (!result.success) {
    return { error: result.error || "Failed to send email" };
  }

  // Store the message
  const { error: msgError } = await supabase.from("application_messages").insert({
    application_id: applicationId,
    direction: "outbound",
    from_email: process.env.EMAIL_FROM || "noreply@wafflecamp.com",
    to_email: profile.email,
    subject,
    body,
    resend_id: result.id,
    sender_user_id: user.id,
  });

  if (msgError) {
    logError(msgError, { action: "sendApplicationMessage" });
  }

  // Create audit log entry
  const { error: auditError } = await supabase.from("application_audit_logs").insert({
    application_id: applicationId,
    actor_user_id: user.id,
    action: "message_sent",
    details: { subject, resend_id: result.id },
  });

  if (auditError) {
    logError(auditError, { action: "sendApplicationMessage" });
  }

  invalidate.adminApplications();
  return { success: true };
}

export type ActivityItem = {
  id: string;
  type: "audit" | "message";
  timestamp: string;
  action?: string;
  details?: Record<string, unknown>;
  direction?: "inbound" | "outbound";
  subject?: string;
  body?: string;
  from_email?: string;
  actor_name?: string;
};

export async function getApplicationActivity(applicationId: string): Promise<ActivityItem[]> {
  const supabase = createServiceClient();

  // Fetch audit logs
  const { data: auditLogs, error: auditError } = await supabase
    .from("application_audit_logs")
    .select("id, action, details, created_at, actor_user_id")
    .eq("application_id", applicationId)
    .order("created_at", { ascending: false });

  if (auditError) {
    logError(auditError, { action: "getApplicationActivity" });
  }

  // Fetch messages
  const { data: messages, error: msgError } = await supabase
    .from("application_messages")
    .select("id, direction, subject, body, from_email, sent_at, sender_user_id")
    .eq("application_id", applicationId)
    .order("sent_at", { ascending: false });

  if (msgError) {
    logError(msgError, { action: "getApplicationActivity" });
  }

  // Collect all user IDs to fetch profile names
  const userIds = new Set<string>();
  for (const log of auditLogs || []) {
    if (log.actor_user_id) userIds.add(log.actor_user_id);
  }
  for (const msg of messages || []) {
    if (msg.sender_user_id) userIds.add(msg.sender_user_id);
  }

  // Fetch profile names for all actors
  const profileMap = new Map<string, string>();
  if (userIds.size > 0) {
    const { data: profiles } = await supabase.from("profiles").select("id, name").in("id", Array.from(userIds));

    for (const profile of profiles || []) {
      profileMap.set(profile.id, profile.name || "Unknown");
    }
  }

  // Combine and sort by timestamp
  const items: ActivityItem[] = [];

  for (const log of auditLogs || []) {
    items.push({
      id: log.id,
      type: "audit",
      timestamp: log.created_at ?? new Date().toISOString(),
      action: log.action,
      details: log.details as Record<string, unknown>,
      actor_name: log.actor_user_id ? profileMap.get(log.actor_user_id) || "Unknown" : "System",
    });
  }

  for (const msg of messages || []) {
    items.push({
      id: msg.id,
      type: "message",
      timestamp: msg.sent_at ?? new Date().toISOString(),
      direction: msg.direction as "inbound" | "outbound",
      subject: msg.subject,
      body: msg.body,
      from_email: msg.from_email,
      actor_name: msg.sender_user_id ? profileMap.get(msg.sender_user_id) || msg.from_email : msg.from_email,
    });
  }

  // Sort by timestamp descending
  items.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

  return items;
}
