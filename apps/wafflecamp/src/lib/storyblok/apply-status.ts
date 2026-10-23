/**
 * Storyblok content for the Apply Status page (/apply/status).
 * All fields are optional; app falls back to in-code defaults when empty.
 */

// ---------------------------------------------------------------------------
// Block names (must match Storyblok technical names)
// ---------------------------------------------------------------------------

export const APPLY_STATUS_BLOCK_NAMES = {
  content: "apply_status_content",
} as const;

// ---------------------------------------------------------------------------
// Blok type
// ---------------------------------------------------------------------------

export interface ApplyStatusBlok {
  _uid: string;
  component: string;
  _editable?: string;
  [key: string]: unknown;
}

// ---------------------------------------------------------------------------
// Story type
// ---------------------------------------------------------------------------

export interface ApplyStatusStory {
  id: number;
  content: {
    sections?: ApplyStatusBlok[];
    [key: string]: unknown;
  };
}

// ---------------------------------------------------------------------------
// Defaults (used when Storyblok field is empty)
// ---------------------------------------------------------------------------

export const APPLY_STATUS_DEFAULTS = {
  content: {
    // Status-specific content
    pending_title: "Application Under Review",
    pending_description:
      "Thank you for applying! Our team is reviewing your application. We typically respond within 5-7 days.",
    pending_badge: "Pending Review",
    invite_sent_title: "Interview Invitation Sent",
    invite_sent_description:
      "Great news! We'd like to get to know you better. Please check your email for an interview invitation link and schedule a time that works for you.",
    invite_sent_badge: "Action Required",
    invite_help: "Can't find the email? Check your spam folder or contact us at info@wafflecamp.com",
    interview_scheduled_title: "Interview Scheduled",
    interview_scheduled_description:
      "Your interview is confirmed! We look forward to meeting you. Check your email for the calendar invite with video call details.",
    interview_scheduled_badge: "Interview Scheduled",
    interview_label: "Interview scheduled for:",
    interviewed_title: "Interview Complete",
    interviewed_description:
      "Thank you for taking the time to meet with us! We're discussing your application and will reach out soon with our decision.",
    interviewed_badge: "Under Consideration",
    approved_title: "Welcome to Waffles & House!",
    approved_description:
      "Congratulations! Your application has been approved. Check your email for next steps including payment information and camp guidelines.",
    approved_badge: "Approved",
    dashboard_button: "Go to Member Dashboard",
    rejected_title: "Application Status",
    rejected_description:
      "Thank you for your interest in Waffles & House. Unfortunately, we're unable to offer you a spot this year. We encourage you to apply again next year.",
    rejected_badge: "Not Accepted",
    // Shared labels
    details_heading: "Application Details",
    applied_label: "Applied:",
    year_label: "Year:",
  },
} as const;

// ---------------------------------------------------------------------------
// Exported getter — returns defaults directly
// ---------------------------------------------------------------------------

export async function getApplyStatusStory(_version: "draft" | "published"): Promise<ApplyStatusStory | null> {
  return null;
}

// ---------------------------------------------------------------------------
// Field helper
// ---------------------------------------------------------------------------

export function blokText(blok: ApplyStatusBlok, field: string, fallback: string): string {
  const val = blok[field];
  if (typeof val === "string" && val.trim()) return val.trim();
  return fallback;
}
