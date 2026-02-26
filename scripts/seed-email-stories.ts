/**
 * Seed Storyblok email template stories via the Management API.
 *
 * Creates:
 * 1. Two component definitions: `email_base` and `email_template`
 * 2. An `emails/` folder
 * 3. A base story (`emails/base`) with shared header/footer content
 * 4. Per-template stories seeded with current hardcoded copy
 *
 * Idempotent: skips components and stories that already exist.
 *
 * Required env vars (from .envrc or .env.local):
 *   STORYBLOK_MANAGEMENT_TOKEN — Personal access token from Storyblok
 *   STORYBLOK_SPACE_ID         — Space ID (default: 290481813731719)
 *
 * Usage:
 *   npx tsx scripts/seed-email-stories.ts
 *   npx tsx scripts/seed-email-stories.ts --dry-run
 */

import { readFileSync } from "node:fs";

// ---------------------------------------------------------------------------
// Load env (script runs outside Next.js, so no automatic env loading)
// ---------------------------------------------------------------------------

function loadEnvFile(path: string) {
  try {
    const content = readFileSync(path, "utf-8");
    for (const line of content.split("\n")) {
      const match = line.match(/^export\s+([^#=]+)=(.*)$/) || line.match(/^([^#=]+)=(.*)$/);
      if (match) {
        const key = match[1].trim();
        let val = match[2].trim();
        // Strip surrounding quotes
        if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
          val = val.slice(1, -1);
        }
        if (!process.env[key]) {
          process.env[key] = val;
        }
      }
    }
  } catch {
    // File not found — skip silently
  }
}

loadEnvFile(".envrc");
loadEnvFile(".env.local");
loadEnvFile(".env");

const MANAGEMENT_TOKEN = process.env.STORYBLOK_MANAGEMENT_TOKEN;
const SPACE_ID = process.env.STORYBLOK_SPACE_ID || "290481813731719";
const DRY_RUN = process.argv.includes("--dry-run");

if (!MANAGEMENT_TOKEN) {
  // biome-ignore lint/suspicious/noConsole: CLI script
  console.error("Error: STORYBLOK_MANAGEMENT_TOKEN is required\nSet it in .envrc or .env.local");
  process.exit(1);
}

const TOKEN: string = MANAGEMENT_TOKEN;
const API_BASE = `https://mapi.storyblok.com/v1/spaces/${SPACE_ID}`;

// ---------------------------------------------------------------------------
// HTTP helper
// ---------------------------------------------------------------------------

async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const url = `${API_BASE}${path}`;
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: TOKEN,
      "Content-Type": "application/json",
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Storyblok API ${method} ${path} failed (${res.status}): ${text}`);
  }

  if (res.status === 204) return {} as T;
  return res.json() as T;
}

// ---------------------------------------------------------------------------
// Component definitions
// ---------------------------------------------------------------------------

interface StoryblokComponent {
  id: number;
  name: string;
}

const EMAIL_BASE_SCHEMA = {
  name: "email_base",
  display_name: "Email Base",
  is_root: true,
  is_nestable: false,
  schema: {
    logo_image: {
      type: "asset",
      display_name: "Logo Image",
      description: "Upload a logo image for the email header. If empty, Logo Text is used instead.",
      filetypes: ["images"],
    },
    logo_text: {
      type: "text",
      display_name: "Logo Text",
      default_value: "🧇 Waffles & House",
      description: "Fallback text shown when no logo image is uploaded.",
    },
    footer_text: {
      type: "text",
      display_name: "Footer Text",
      default_value: "Waffles & House Theme Camp \u2022 Burning Man",
    },
    footer_url: { type: "text", display_name: "Footer URL", default_value: "https://wafflecamp.com" },
    footer_url_text: { type: "text", display_name: "Footer URL Text", default_value: "wafflecamp.com" },
    noreply_text: {
      type: "richtext",
      display_name: "No-Reply Text",
    },
    contact_email: { type: "text", display_name: "Contact Email", default_value: "info@wafflecamp.com" },
  },
};

const EMAIL_TEMPLATE_SCHEMA = {
  name: "email_template",
  display_name: "Email Template",
  is_root: true,
  is_nestable: false,
  schema: {
    subject: {
      type: "text",
      display_name: "Subject",
      description: "Email subject line. Supports {{variable}} placeholders.",
    },
    preview_text: {
      type: "text",
      display_name: "Preview Text",
      description: "Inbox preview/preheader text. Supports {{variable}} placeholders.",
    },
    heading: { type: "text", display_name: "Heading", description: "Main heading displayed at top of email body." },
    body: {
      type: "richtext",
      display_name: "Body",
      description: "Main body copy. Supports {{variable}} placeholders. Use the toolbar for formatting.",
    },
    cta_text: {
      type: "text",
      display_name: "CTA Button Text",
      description: "Button label. Leave empty for no button.",
    },
    cta_url: {
      type: "text",
      display_name: "CTA Button URL",
      description: "Button URL. Supports {{variable}} placeholders.",
    },
    sign_off: {
      type: "text",
      display_name: "Sign-Off",
      description: 'Closing line, e.g., "See you on the playa! 🌵"',
    },
    sign_off_name: {
      type: "text",
      display_name: "Sign-Off Name",
      description: 'Attribution, e.g., "The Waffles & House Team"',
    },
    available_variables: {
      type: "textarea",
      display_name: "Available Variables",
      description:
        "Auto-generated reference of {{variable}} placeholders for this template. Re-run seed script to update.",
    },
  },
};

async function ensureComponent(schema: { name: string; is_root?: boolean; [key: string]: unknown }): Promise<number> {
  // List existing components
  const { components } = await api<{ components: StoryblokComponent[] }>("GET", "/components");
  const existing = components.find((c) => c.name === schema.name);

  if (existing) {
    // Update if is_root needs to change
    if (!DRY_RUN) {
      await api("PUT", `/components/${existing.id}`, { component: schema });
      console.log(`  ✓ Component "${schema.name}" updated (id: ${existing.id})`);
    } else {
      console.log(`  ✓ Component "${schema.name}" exists (id: ${existing.id})`);
    }
    return existing.id;
  }

  if (DRY_RUN) {
    console.log(`  [DRY RUN] Would create component "${schema.name}"`);
    return 0;
  }

  const { component } = await api<{ component: StoryblokComponent }>("POST", "/components", { component: schema });
  console.log(`  ✓ Created component "${schema.name}" (id: ${component.id})`);
  return component.id;
}

// ---------------------------------------------------------------------------
// Folder management
// ---------------------------------------------------------------------------

interface StoryblokStory {
  id: number;
  slug: string;
  full_slug: string;
  name: string;
  parent_id: number;
  is_folder?: boolean;
}

async function ensureFolder(name: string, slug: string): Promise<number> {
  // Check if folder exists by listing stories
  const { stories } = await api<{ stories: StoryblokStory[] }>("GET", `/stories?with_slug=${slug}&is_folder=true`);
  const existing = stories.find((s) => s.slug === slug || s.full_slug === slug);

  if (existing) {
    console.log(`  ✓ Folder "${slug}" exists (id: ${existing.id})`);
    return existing.id;
  }

  if (DRY_RUN) {
    console.log(`  [DRY RUN] Would create folder "${slug}"`);
    return 0;
  }

  const { story } = await api<{ story: StoryblokStory }>("POST", "/stories", {
    story: {
      name,
      slug,
      is_folder: true,
      default_root: "email_template",
    },
  });
  console.log(`  ✓ Created folder "${slug}" (id: ${story.id})`);
  return story.id;
}

// ---------------------------------------------------------------------------
// Story creation
// ---------------------------------------------------------------------------

interface TemplateStoryContent {
  component: string;
  subject?: string;
  preview_text?: string;
  heading?: string;
  body?: string | { type: "doc"; content: RichtextNode[] };
  cta_text?: string;
  cta_url?: string;
  sign_off?: string;
  sign_off_name?: string;
  available_variables?: string;
  // Base-specific fields
  logo_text?: string;
  footer_text?: string;
  footer_url?: string;
  footer_url_text?: string;
  noreply_text?: string | { type: "doc"; content: RichtextNode[] };
  contact_email?: string;
}

async function ensureStory(
  name: string,
  slug: string,
  parentId: number,
  content: TemplateStoryContent,
  /** Preview path override — tells Storyblok Visual Editor which URL to load */
  previewPath?: string,
): Promise<void> {
  const fullSlug = `emails/${slug}`;
  const { stories } = await api<{ stories: StoryblokStory[] }>("GET", `/stories?with_slug=${fullSlug}`);
  const existing = stories.find((s) => s.full_slug === fullSlug || s.slug === slug);

  if (existing) {
    // Fetch current content so we merge (not replace) — Storyblok PUTs replace content entirely
    if (!DRY_RUN) {
      const { story: full } = await api<{ story: { content: Record<string, unknown> } }>(
        "GET",
        `/stories/${existing.id}`,
      );
      const merged = { ...content }; // seed values
      // Preserve editor-customized fields: only fill in fields that are empty/missing in the live story
      for (const [key, seedVal] of Object.entries(content)) {
        const liveVal = full.content[key];
        if (liveVal !== undefined && liveVal !== "" && liveVal !== null) {
          (merged as Record<string, unknown>)[key] = liveVal; // keep editor value
        } else {
          (merged as Record<string, unknown>)[key] = seedVal; // fill from seed
        }
      }
      // Always force correct component
      (merged as Record<string, unknown>).component = content.component;
      // Preserve _uid from live story
      if (full.content._uid) {
        (merged as Record<string, unknown>)._uid = full.content._uid;
      }

      await api("PUT", `/stories/${existing.id}`, {
        story: {
          content: merged,
          ...(previewPath ? { path: previewPath } : {}),
        },
      });
      console.log(`  ✓ Story "${fullSlug}" exists (id: ${existing.id}) — content synced`);
    } else {
      console.log(`  ✓ Story "${fullSlug}" exists (id: ${existing.id})`);
    }
    return;
  }

  if (DRY_RUN) {
    console.log(`  [DRY RUN] Would create story "${fullSlug}"${previewPath ? ` (path: ${previewPath})` : ""}`);
    return;
  }

  const { story } = await api<{ story: StoryblokStory }>("POST", "/stories", {
    story: {
      name,
      slug,
      parent_id: parentId,
      content,
      ...(previewPath ? { path: previewPath } : {}),
    },
  });
  console.log(`  ✓ Created story "${fullSlug}" (id: ${story.id})`);
}

// ---------------------------------------------------------------------------
// Template data (seeded from current hardcoded copy)
// ---------------------------------------------------------------------------

interface TemplateSeed {
  /** Human-readable name for Storyblok UI */
  name: string;
  /** Slug (used in URL path: emails/{slug}) */
  slug: string;
  /** Content fields */
  content: Omit<TemplateStoryContent, "component">;
}

// ---------------------------------------------------------------------------
// Richtext conversion helper
// ---------------------------------------------------------------------------

interface RichtextNode {
  type: string;
  text?: string;
  content?: RichtextNode[];
}

/**
 * Convert plain text to Storyblok richtext document format.
 * - Double newlines (\n\n) become separate paragraph nodes
 * - Single newlines (\n) become hard_break nodes within a paragraph
 */
function textToRichtext(text: string): { type: "doc"; content: RichtextNode[] } {
  const paragraphs = text.split(/\n\s*\n/);
  return {
    type: "doc",
    content: paragraphs.map((p) => {
      const trimmed = p.trim();
      if (!trimmed) {
        return { type: "paragraph" };
      }
      const lines = trimmed.split("\n");
      const content: RichtextNode[] = [];
      for (let i = 0; i < lines.length; i++) {
        if (lines[i]) {
          content.push({ type: "text", text: lines[i] });
        }
        if (i < lines.length - 1) {
          content.push({ type: "hard_break" });
        }
      }
      return { type: "paragraph", content };
    }),
  };
}

// ---------------------------------------------------------------------------
// Per-template variable reference (mirrors TEMPLATE_VARIABLE_MAP in app code)
// ---------------------------------------------------------------------------

/**
 * Maps story slugs to their available {{variable}} placeholders.
 * Formatted as one variable per line for readability in the Storyblok UI.
 * Kept in sync with src/lib/email/template-variables.ts manually.
 */
const SLUG_VARIABLES: Record<string, string> = {
  "application-received": `{{firstName}} — Applicant's first name`,

  "application-status-invite": [
    `{{firstName}} — Applicant's first name`,
    `{{interviewLink}} — URL to schedule interview`,
  ].join("\n"),

  "application-status-invite-manual": `{{firstName}} — Applicant's first name`,

  "application-status-approved": [
    `{{firstName}} — Applicant's first name`,
    `{{paymentLink}} — URL to payment page`,
    `{{whatsappUrl}} — WhatsApp group invite URL`,
    `{{instagramUrl}} — Instagram page URL`,
  ].join("\n"),

  "application-status-waitlisted": `{{firstName}} — Applicant's first name`,

  "application-status-rejected": [
    `{{firstName}} — Applicant's first name`,
    `{{rejectionReason}} — Optional rejection reason`,
  ].join("\n"),

  "interviewer-assigned": [
    `{{interviewerFirstName}} — Interviewer's first name`,
    `{{applicantName}} — Applicant's full name`,
    `{{applicationUrl}} — URL to view application`,
  ].join("\n"),

  "interview-confirmation-candidate": [
    `{{candidateName}} — Candidate's name`,
    `{{interviewDate}} — Formatted date`,
    `{{interviewTime}} — Formatted time`,
    `{{timezone}} — Timezone display name`,
    `{{meetLink}} — Video call URL`,
    `{{duration}} — Interview duration in minutes`,
  ].join("\n"),

  "interview-confirmation-interviewer": [
    `{{interviewerName}} — Interviewer's name`,
    `{{candidateName}} — Candidate's name`,
    `{{interviewDate}} — Formatted date`,
    `{{interviewTime}} — Formatted time`,
    `{{timezone}} — Timezone display name`,
    `{{meetLink}} — Video call URL`,
    `{{duration}} — Interview duration in minutes`,
  ].join("\n"),

  "interview-cancellation-candidate": [
    `{{candidateName}} — Candidate's name`,
    `{{wasAtDate}} — Date of cancelled interview`,
    `{{wasAtTime}} — Time of cancelled interview`,
    `{{timezone}} — Timezone display name`,
    `{{rebookUrl}} — URL to rebook interview`,
  ].join("\n"),

  "interview-cancellation-interviewer": [
    `{{candidateName}} — Candidate's name`,
    `{{wasAtDate}} — Date of cancelled interview`,
    `{{wasAtTime}} — Time of cancelled interview`,
    `{{timezone}} — Timezone display name`,
  ].join("\n"),

  "payment-reminder": [
    `{{firstName}} — Member's first name`,
    `{{amountOwed}} — Amount owed (pre-formatted)`,
    `{{dueDate}} — Due date string`,
    `{{paymentUrl}} — URL to payment page`,
  ].join("\n"),

  "payment-confirmation-full": [
    `{{firstName}} — Member's first name`,
    `{{amount}} — Payment amount (pre-formatted)`,
    `{{portalUrl}} — URL to member portal`,
  ].join("\n"),

  "payment-confirmation-partial": [
    `{{firstName}} — Member's first name`,
    `{{amount}} — Payment amount (pre-formatted)`,
    `{{portalUrl}} — URL to member portal`,
  ].join("\n"),

  "shift-assignment-notification": [
    `{{firstName}} — Member's first name`,
    `(Shift details are rendered dynamically — not editable via CMS)`,
  ].join("\n"),

  "shift-reminder": [
    `{{firstName}} — Member's first name`,
    `{{shiftType}} — Type of shift (e.g., Waffle Shift)`,
    `{{shiftDate}} — Formatted date of shift`,
    `{{startTime}} — Shift start time`,
    `{{endTime}} — Shift end time`,
    `{{location}} — Shift location`,
  ].join("\n"),

  "document-reminder-initial": [
    `{{firstName}} — Member's first name`,
    `{{documentName}} — Name of the document`,
    `{{deadline}} — Formatted deadline date`,
    `{{signUrl}} — URL to sign the document`,
  ].join("\n"),

  "document-reminder-overdue": [
    `{{firstName}} — Member's first name`,
    `{{documentName}} — Name of the document`,
    `{{deadline}} — Formatted deadline date`,
    `{{signUrl}} — URL to sign the document`,
  ].join("\n"),

  "chat-group-invitation": [
    `{{firstName}} — Recipient's first name`,
    `{{groupName}} — Chat group name`,
    `{{platform}} — Platform name (e.g., whatsapp, signal)`,
    `{{description}} — Optional group description`,
    `{{inviteLink}} — Invite URL`,
    `{{invitedByName}} — Name of person who invited`,
  ].join("\n"),

  "onboarding-reminder": [
    `{{firstName}} — Member's first name`,
    `(Pending items are rendered dynamically — not editable via CMS)`,
  ].join("\n"),

  "travel-date-nudge": [`{{firstName}} — Member's first name`, `{{profileUrl}} — URL to profile page`].join("\n"),

  "bulk-import-welcome": `{{firstName}} — Member's first name`,

  "donation-thanks": [`{{firstName}} — Donor's first name`, `{{amount}} — Donation amount (pre-formatted)`].join("\n"),
};

const TEMPLATE_SEEDS: TemplateSeed[] = [
  {
    name: "Application Received",
    slug: "application-received",
    content: {
      subject: "We received your application!",
      preview_text: "We received your application!",
      heading: "We received your application! 🧇",
      body: `Hi {{firstName}},

Thanks for applying to join Waffles & House for this year's burn!

We have received your application and it is currently sitting in our review queue. We know waiting is the hardest part, but we are a volunteer-run "dusty family" reviewing these carefully to ensure we build the best possible crew.

What happens next?
Our Membership team (Rowan, Ellis, and Sage) is reviewing applications in batches. If we think you might be a good fit, you'll receive an email inviting you to schedule a quick "Vibe Check" video call.

In the meantime, start dreaming of syrup and basslines.`,
      sign_off: "Cheers,",
      sign_off_name: "The Waffles & House Team",
    },
  },
  {
    name: "Interview Invite",
    slug: "application-status-invite",
    content: {
      subject: "Your Waffles & House application update",
      preview_text: "Your Waffles & House application update",
      heading: "Application Update",
      body: `Hi {{firstName}},

We loved reading your application and would love to "put a face to the name"!

We want to invite you to a short video call. This isn't a corporate interview — it's just a chance for us to get to know you, explain how our camp runs (from Waffle shifts to the Waffolympics), and answer any questions you have about camping with us.

Heads up: We are looking for self-reliant campers who are excited to participate. If you are a virgin burner, please be prepared to discuss your prep plans!`,
      cta_text: "Pick a Time That Works for You",
      cta_url: "{{interviewLink}}",
      sign_off: "See you on the playa! 🌵",
    },
  },
  {
    name: "Interview Invite (Manual)",
    slug: "application-status-invite-manual",
    content: {
      subject: "Your Waffles & House application update",
      preview_text: "Your Waffles & House application update",
      heading: "Application Update",
      body: `Hi {{firstName}},

We loved reading your application and would love to "put a face to the name"!

We want to invite you to a short video call. This isn't a corporate interview — it's just a chance for us to get to know you, explain how our camp runs (from Waffle shifts to the Waffolympics), and answer any questions you have about camping with us.

How to schedule your call:
Just reply to this email with a few times you're available over the next few days and we'll get something on the calendar!

Heads up: We are looking for self-reliant campers who are excited to participate. If you are a virgin burner, please be prepared to discuss your prep plans!`,
      sign_off: "See you on the playa! 🌵",
    },
  },
  {
    name: "Application Approved",
    slug: "application-status-approved",
    content: {
      subject: "Welcome to Waffles & House!",
      preview_text: "Your Waffles & House application update",
      heading: "Application Update",
      body: `Hi {{firstName}},

🎉 Welcome to Waffles & House! We're so excited to have you as part of the family! This year's Burn is shaping up to be the sweetest one yet, and we can't wait to butter you up with all the fun!

To secure your spot on the roster, please complete the following steps ASAP.

Step 1: Pay Your Dues
Camp dues are sliding scale. This covers power, showers, meals, and our epic camp infrastructure. Don't forget to include the RV/trailer fee if you're bringing one!

Step 2: Join Camp WhatsApp
This is where you'll chat with campmates, share resources, and get all the important details about camping with us this year!

Step 3: Read the Meownual
Our operations guide has everything you need to know about shifts, events, and camp life.

Reminders:
• You are required to work 1 Waffle Shift and 1 Dinner Shift
• Participation in the Waffolympics (Friday) and Strike is mandatory
• Everyone helps leave no trace!

We can't wait to see you in the dust!`,
      cta_text: "Pay Dues Here",
      cta_url: "{{paymentLink}}",
      sign_off: "See you on the playa! 🌵",
    },
  },
  {
    name: "Application Waitlisted",
    slug: "application-status-waitlisted",
    content: {
      subject: "Your Waffles & House application update",
      preview_text: "Your Waffles & House application update",
      heading: "Application Update",
      body: `Hi {{firstName}},

Thank you so much for taking the time to apply and chat with us. We loved meeting you and truly appreciate your interest in Waffles & House.

We've had an overwhelming number of applicants this year, and while we think you'd be a great fit, we've reached our capacity limit for now. You're on our waitlist, and we'll reach out right away if a spot opens up.

In the meantime, keep an eye on your inbox — spots do open up, and we'd love to have you join us.

We hope you have an incredible Burn regardless, and please stop by for a waffle and a dance on playa!`,
      sign_off: "See you on the playa! 🌵",
    },
  },
  {
    name: "Application Rejected",
    slug: "application-status-rejected",
    content: {
      subject: "Your Waffles & House application update",
      preview_text: "Your Waffles & House application update",
      heading: "Application Update",
      body: `Hi {{firstName}},

Thank you so much for taking the time to apply and chat with us. We truly appreciate your interest in Waffles & House.

We have had an overwhelming number of applicants this year and have to make some very difficult decisions to keep our camp size manageable. Unfortunately, we are unable to offer you a spot in the camp for this year.

This decision is never easy, and often comes down to simple capacity constraints. We hope you have an incredible Burn, and please stop by for a waffle and a dance on playa!`,
      sign_off: "See you on the playa! 🌵",
    },
  },
  {
    name: "Interviewer Assigned",
    slug: "interviewer-assigned",
    content: {
      subject: "New interview assignment: {{applicantName}}",
      preview_text: "You've been assigned as interviewer for {{applicantName}}",
      heading: "New Interview Assignment",
      body: `Hi {{interviewerFirstName}},

You've been assigned as the interviewer for {{applicantName}}. Please review their application and reach out to schedule an interview.

Once you've completed the interview, mark it as complete in the admin panel and add any notes or red flags.`,
      cta_text: "View Application",
      cta_url: "{{applicationUrl}}",
    },
  },
  {
    name: "Interview Confirmation (Candidate)",
    slug: "interview-confirmation-candidate",
    content: {
      subject: "Your Waffles & House interview is confirmed!",
      preview_text: "Your Waffles & House interview is confirmed!",
      heading: "Interview Confirmed!",
      body: `Hi {{candidateName}},

Awesome news! Your interview with Waffles & House is all set. We're looking forward to meeting you!

What to expect: This is a casual conversation where we get to know you, explain how our camp works, and answer any questions you have. It's not a job interview — we just want to meet the person behind the application!

Pro tip: Come ready to tell us what excites you about Burning Man and any questions you have about camping with us.

Need to reschedule? Reply to this email and we'll help you find a new time.

See you soon!`,
      cta_text: "Join Video Call",
      cta_url: "{{meetLink}}",
    },
  },
  {
    name: "Interview Confirmation (Interviewer)",
    slug: "interview-confirmation-interviewer",
    content: {
      subject: "Interview scheduled with {{candidateName}}",
      preview_text: "Interview scheduled with {{candidateName}}",
      heading: "New Interview Scheduled",
      body: `Hi {{interviewerName}},

You have a new interview scheduled with {{candidateName}}.

Reminder: Review the applicant's profile before the call. Use the Interview Guide panel for the conversation script and red flags to watch for.`,
      cta_text: "Join Google Meet",
      cta_url: "{{meetLink}}",
    },
  },
  {
    name: "Interview Cancelled (Candidate)",
    slug: "interview-cancellation-candidate",
    content: {
      subject: "Your Waffles & House interview has been cancelled",
      preview_text: "Your Waffles & House interview has been cancelled",
      heading: "Interview Cancelled",
      body: `Hi {{candidateName}},

Your interview that was scheduled has been cancelled.

If you'd like to reschedule, you can book a new time using the link below.

If you have any questions, just reply to this email.`,
      cta_text: "Schedule New Interview",
      cta_url: "{{rebookUrl}}",
    },
  },
  {
    name: "Interview Cancelled (Interviewer)",
    slug: "interview-cancellation-interviewer",
    content: {
      subject: "Interview with {{candidateName}} cancelled",
      preview_text: "Interview with {{candidateName}} cancelled",
      heading: "Interview Cancelled",
      body: `The interview with {{candidateName}} has been cancelled.

The time slot is now free on your calendar.`,
    },
  },
  {
    name: "Payment Reminder",
    slug: "payment-reminder",
    content: {
      // biome-ignore lint/suspicious/noTemplateCurlyInString: mustache variable with dollar sign
      subject: "Payment reminder: ${{amountOwed}} due {{dueDate}}",
      // biome-ignore lint/suspicious/noTemplateCurlyInString: mustache variable with dollar sign
      preview_text: "Payment reminder: ${{amountOwed}} due {{dueDate}}",
      heading: "Payment Reminder",
      body: `Hi {{firstName}},

This is a friendly reminder that your Waffles & House dues are due.

Amount Due: ${"$"}{{amountOwed}}
Due Date: {{dueDate}}

If you've already made a payment, please disregard this email. Payments can take a few days to process.

Questions? Reply to this email and we'll help you out.`,
      cta_text: "Pay Now",
      cta_url: "{{paymentUrl}}",
      sign_off: "See you on the playa! 🌵",
    },
  },
  {
    name: "Payment Confirmation (Full)",
    slug: "payment-confirmation-full",
    content: {
      subject: "You're officially on the roster!",
      preview_text: "Payment received - You're officially on the roster!",
      heading: "🎉 You're Officially a Waffle!",
      body: `Hi {{firstName}},

Your payment of {{amount}} has been received and you are now officially on the roster for Burning Man! Welcome to the family.

We are so excited to have you join us in the dust. Here's what happens next:

1. Complete your documents — Sign the liability waiver and any other required docs.
2. Join the camp chat — Connect with your fellow Waffles and stay in the loop.
3. Start planning! — Check out the member portal for packing lists, travel coordination, and all the details you need.
4. Browse & post on Camp List — Find rideshares, gear swaps, and more at camp-list.example.com.

Mark your calendar:
• WaffOlympics — Friday on playa. Participation is mandatory (and epic).
• Strike — Sunday/Monday. All hands on deck to leave no trace.

Questions? Reach out to your camp leads or reply to this email.`,
      cta_text: "Go to Member Portal",
      cta_url: "{{portalUrl}}",
      sign_off: "See you in the dust! 🌵",
    },
  },
  {
    name: "Payment Confirmation (Partial)",
    slug: "payment-confirmation-partial",
    content: {
      subject: "Payment received - Thank you!",
      preview_text: "Payment received - Thank you!",
      heading: "Payment Received",
      body: `Hi {{firstName}},

Thank you! We've received your payment of {{amount}}.

You still have a remaining balance. Once you're fully paid, you'll be added to the official roster and gain full access to sign up for shifts and join camp activities.`,
      cta_text: "View Payment Status",
      cta_url: "{{portalUrl}}",
      sign_off: "See you in the dust! 🌵",
    },
  },
  {
    name: "Shift Assignment",
    slug: "shift-assignment-notification",
    content: {
      subject: "Your shift assignments for Burning Man",
      preview_text: "Your shift assignments for Burning Man",
      heading: "Your Shift Assignments",
      body: `Hi {{firstName}},

The shift schedule has been published! Here are your confirmed shift assignments:

(Shift details are inserted dynamically)

Please arrive a few minutes early for each shift. If you have any conflicts or need to make changes, let a shift lead know as soon as possible.

Thank you for volunteering! 🧇`,
      cta_text: "View Your Shifts",
      cta_url: "https://waffles.camp/member/shifts",
    },
  },
  {
    name: "Shift Reminder",
    slug: "shift-reminder",
    content: {
      subject: "Shift reminder: {{shiftType}} tomorrow at {{startTime}}",
      preview_text: "Shift reminder: {{shiftType}} tomorrow at {{startTime}}",
      heading: "Shift Reminder",
      body: `Hi {{firstName}},

Just a reminder that you have a shift tomorrow!

{{shiftType}}
{{shiftDate}}
{{startTime}} - {{endTime}}
{{location}}

Please arrive a few minutes early. If you can't make it, let us know ASAP so we can find a replacement.

Thank you for contributing to the camp! 🧇`,
    },
  },
  {
    name: "Document Reminder (Initial)",
    slug: "document-reminder-initial",
    content: {
      subject: "Document signature required: {{documentName}}",
      preview_text: "Document signature required: {{documentName}}",
      heading: "Document Signature Required",
      body: `Hi {{firstName}},

Please sign this document at your earliest convenience.

Document: {{documentName}}
Due: {{deadline}}

This document is required for your participation in camp. If you have any questions about the contents, please reach out.`,
      cta_text: "Sign Document",
      cta_url: "{{signUrl}}",
    },
  },
  {
    name: "Document Reminder (Overdue)",
    slug: "document-reminder-overdue",
    content: {
      subject: "OVERDUE: {{documentName}} signature required",
      preview_text: "Document signature overdue: {{documentName}}",
      heading: "Document Signature Overdue",
      body: `Hi {{firstName}},

This document is now overdue. Please sign immediately.

Document: {{documentName}}
Due: {{deadline}}

This document is required for your participation in camp. If you have any questions about the contents, please reach out.`,
      cta_text: "Sign Document Now",
      cta_url: "{{signUrl}}",
    },
  },
  {
    name: "Chat Group Invitation",
    slug: "chat-group-invitation",
    content: {
      subject: "Join {{groupName}}",
      preview_text: "Join {{groupName}} on {{platform}}",
      heading: "You're invited to join {{groupName}}",
      body: `Hi {{firstName}},

{{invitedByName}} has invited you to join the "{{groupName}}" chat group.

{{description}}

If the button doesn't work, you can copy and paste this link into your browser:
{{inviteLink}}`,
      cta_text: "Join Group",
      cta_url: "{{inviteLink}}",
    },
  },
  {
    name: "Onboarding Reminder",
    slug: "onboarding-reminder",
    content: {
      subject: "Quick reminder from Waffles & House",
      preview_text: "Just a friendly nudge from Waffles & House",
      heading: "Quick Reminder",
      body: `Hi {{firstName}},

Just a friendly nudge! We noticed you haven't completed some onboarding items yet. No worries — we know you're busy — but we want to make sure you're all set for camp!

(Pending items are inserted dynamically)

Once you've completed these, you'll be all set! If you have any questions or need help, just reply to this email — we're here for you.`,
      sign_off: "See you on the playa! 🌵",
    },
  },
  {
    name: "Travel Date Nudge",
    slug: "travel-date-nudge",
    content: {
      subject: "Please confirm your travel dates for Burning Man",
      preview_text: "Please confirm your travel dates for Burning Man",
      heading: "Travel Dates Needed",
      body: `Hi {{firstName}},

We noticed your travel dates are still marked as unsure. Knowing when everyone arrives and departs helps us plan shifts, meals, and logistics for the whole camp.

When you have a better idea of your plans, please update your profile so we can count you in.

If you're still figuring things out, no worries — just update when you can.`,
      cta_text: "Update My Dates",
      cta_url: "{{profileUrl}}",
    },
  },
  {
    name: "Bulk Import Welcome",
    slug: "bulk-import-welcome",
    content: {
      subject: "Welcome to the New Waffles & House Portal",
      preview_text: "Welcome to the New Waffles & House Portal",
      heading: "Welcome to the New Waffles & House Portal",
      body: `Hey {{firstName}},

We built a shiny new home base for our camp — your profile, shifts, payments, and everything camp-related lives here now.

Once you're in, here's what to do:
1. Complete your profile
2. Pay your camp dues
3. Join the WhatsApp group
4. Read the Meownual

See you on the playa!`,
      cta_text: "Visit app.wafflecamp.com",
      cta_url: "https://app.wafflecamp.com",
    },
  },
  {
    name: "Donation Thanks",
    slug: "donation-thanks",
    content: {
      subject: "Thank you for your donation to Waffles & House!",
      preview_text: "Thank you for your donation to Waffles & House!",
      heading: "Thank You for Your Generous Donation!",
      body: `Hi {{firstName}},

On behalf of Big Imagination's Waffles & House Camp, we sincerely appreciate your generous donation of {{amount}}.

As a 501(c)(3), we can, if you wish, provide you with a letter that serves as an acknowledgment of your financial contribution, which directly supports our camp's infrastructure and helps create an inclusive and welcoming community.

Your generosity has a meaningful impact, ensuring that we can continue to provide an incredible experience for all participants. We are truly grateful for your support — you're amazing!

Please reach out to treasurer@example.org if you wish to receive a letter for your records. No goods or services were provided in exchange for this donation.`,
      sign_off: "With gratitude,",
      sign_off_name: "Rowan and the Waffle Council",
    },
  },
];

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  console.log(`\n🧇 Storyblok Email Template Seeder`);
  console.log(`   Space: ${SPACE_ID}`);
  if (DRY_RUN) console.log("   Mode: DRY RUN (no changes will be made)\n");
  else console.log("   Mode: LIVE\n");

  // 1. Ensure components
  console.log("1. Components:");
  await ensureComponent(EMAIL_BASE_SCHEMA);
  await ensureComponent(EMAIL_TEMPLATE_SCHEMA);

  // 2. Ensure folder
  console.log("\n2. Folder:");
  const folderId = await ensureFolder("Emails", "emails");

  // 3. Create base story
  // Preview uses application_received template so editors can see base changes (logo, footer, noreply) in context
  console.log("\n3. Base story:");
  await ensureStory(
    "Email Base",
    "base",
    folderId,
    {
      component: "email_base",
      logo_text: "🧇 Waffles & House",
      footer_text: "Waffles & House Theme Camp \u2022 Burning Man",
      footer_url: "https://wafflecamp.com",
      footer_url_text: "wafflecamp.com",
      noreply_text: textToRichtext(
        "This email was sent from a no-reply address. Please do not reply directly to this message. If you have questions, reach out to info@wafflecamp.com.",
      ),
      contact_email: "info@wafflecamp.com",
    },
    "admin/email/preview/application_received",
  );

  // 4. Create template stories
  console.log(`\n4. Template stories (${TEMPLATE_SEEDS.length}):`);
  for (const template of TEMPLATE_SEEDS) {
    const content = { ...template.content };
    if (typeof content.body === "string") {
      content.body = textToRichtext(content.body);
    }
    // Add available variables reference for the Variables tab
    const variables = SLUG_VARIABLES[template.slug];
    if (variables) {
      content.available_variables = variables;
    }
    // Convert slug back to templateId (hyphens → underscores) for the preview route
    const templateId = template.slug.replace(/-/g, "_");
    const previewPath = `admin/email/preview/${templateId}`;
    await ensureStory(template.name, template.slug, folderId, { component: "email_template", ...content }, previewPath);
  }

  // 5. Output slug mapping
  console.log("\n5. Template ID → Slug mapping:");
  console.log("   (Use these slugs with fetchEmailTemplateContent)\n");
  for (const template of TEMPLATE_SEEDS) {
    console.log(`   emails/${template.slug}`);
  }

  console.log(`\n✅ Done! ${TEMPLATE_SEEDS.length} templates + 1 base story.`);
  if (DRY_RUN) console.log("   (No changes were made — remove --dry-run to execute)\n");
}

main().catch((err) => {
  console.error("\n❌ Error:", err);
  process.exit(1);
});
