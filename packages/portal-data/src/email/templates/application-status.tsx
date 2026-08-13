import { getCampBranding, getCampFeatures } from "@playa-os/portal-data/config/camp";
import { Link, Section, Text } from "react-email";

import type { EmailBaseContent, EmailTemplateContent } from "../email-content";
import { interpolateVariables } from "../email-content";
import { renderEmailBody } from "../render-email-body";
import { BaseTemplate, styles } from "./base-template";

interface ApplicationStatusProps {
  firstName: string;
  status: "invite_sent" | "approved" | "rejected" | "waitlisted";
  interviewLink?: string;
  /** When true, the email asks the applicant to reply with available times instead of showing a booking link */
  replyToSchedule?: boolean;
  paymentLink?: string;
  rejectionReason?: string;
  /** WhatsApp group invite URL */
  whatsappUrl?: string;
  /** Camp operations manual URL */
  meownualUrl?: string;
  /** Instagram profile URL */
  instagramUrl?: string;
  /** Instagram handle (without @), from `camp_settings.instagram_handle` (PLA-1050). No fallback — unset means the block doesn't render. */
  instagramHandle?: string;
  /** Community classifieds URL, from `camp_settings.classifieds_url` (PLA-1050). No fallback — unset means the block doesn't render. */
  classifiedsUrl?: string;
  /** CMS content for this specific status variant */
  content?: EmailTemplateContent | null;
  /** CMS base content for header/footer */
  baseContent?: EmailBaseContent | null;
  /**
   * The org's own name, from `organizations.name` (PLA-1048). Without it the copy falls back
   * to `getCampBranding()`, which reads a process-wide env var — one value for every tenant,
   * and the literal "Camp" in production.
   */
  campName?: string;
}

// ---------------------------------------------------------------------------
// Per-variant defaults (match seed script content)
// ---------------------------------------------------------------------------

function getInviteDefaults(campName?: string): EmailTemplateContent {
  const camp = { name: campName ?? getCampBranding().name };
  return {
    subject: `Schedule your ${camp.name} vibe check`,
    previewText: "We'd love to chat!",
    heading: "Application Update",
    body: `Hi {{firstName}},

We loved reading your application and would love to "put a face to the name"!

We want to invite you to a short video call. This isn't a stiff corporate screening—it's just a chance for us to get to know you, explain how our camp runs (shifts and camp events), and answer any questions you have about camping with us.`,
    ctaText: "Pick a Time That Works for You",
    ctaUrl: "{{interviewLink}}",
    signOff: "See you on the playa! 🌵",
    signOffName: "",
  };
}

function getApprovedDefaults(campName?: string): EmailTemplateContent {
  const camp = { name: campName ?? getCampBranding().name };
  return {
    subject: `Welcome to ${camp.name}! 🎉`,
    previewText: "You're in! Welcome to the family.",
    heading: "Application Update",
    body: `Hi {{firstName}},

🎉 Welcome to ${camp.name}! We're so excited to have you as part of the family! This year's Burn is shaping up to be the sweetest one yet, and we can't wait to have you join the fun!

To secure your spot on the roster, please complete the following steps ASAP.`,
    ctaText: "",
    ctaUrl: "",
    signOff: "We can't wait to see you in the dust!",
    signOffName: "",
  };
}

function getWaitlistedDefaults(campName?: string): EmailTemplateContent {
  const camp = { name: campName ?? getCampBranding().name };
  return {
    subject: `Your ${camp.name} application update`,
    previewText: `Your ${camp.name} application update`,
    heading: "Application Update",
    body: `Hi {{firstName}},

Thank you so much for taking the time to apply and chat with us. We loved meeting you and truly appreciate your interest in ${camp.name}.

We've had an overwhelming number of applicants this year, and while we think you'd be a great fit, we've reached our capacity limit for now. **You're on our waitlist**, and we'll reach out right away if a spot opens up.

In the meantime, keep an eye on your inbox — spots do open up, and we'd love to have you join us.

We hope you have an incredible Burn regardless, and please stop by and say hi on playa!`,
    ctaText: "",
    ctaUrl: "",
    signOff: "See you on the playa! 🌵",
    signOffName: "",
  };
}

function getRejectedDefaults(campName?: string): EmailTemplateContent {
  const camp = { name: campName ?? getCampBranding().name };
  return {
    subject: `Your ${camp.name} application update`,
    previewText: `Your ${camp.name} application update`,
    heading: "Application Update",
    body: `Hi {{firstName}},

Thank you so much for taking the time to apply and chat with us. We truly appreciate your interest in ${camp.name}.

We have had an overwhelming number of applicants this year and have to make some very difficult decisions to keep our camp size manageable. Unfortunately, we are unable to offer you a spot in the camp for this year.

This decision is never easy, and often comes down to simple capacity constraints. We hope you have an incredible Burn, and please stop by and say hi on playa!`,
    ctaText: "",
    ctaUrl: "",
    signOff: "See you on the playa! 🌵",
    signOffName: "",
  };
}

function getStatusDefaults(campName?: string): Record<ApplicationStatusProps["status"], EmailTemplateContent> {
  return {
    invite_sent: getInviteDefaults(campName),
    approved: getApprovedDefaults(campName),
    waitlisted: getWaitlistedDefaults(campName),
    rejected: getRejectedDefaults(campName),
  };
}

/**
 * The subject line for a status transition, taken from the same per-status defaults the body
 * uses so the two cannot drift.
 *
 * Exists because `transitionApplicationForOrg` previously sent `subject: ""` on the belief
 * that the template filled it in. It does not — `sendEmail` passes the string through
 * verbatim — so that path shipped mail with no subject line at all (PLA-1048).
 */
/**
 * The per-status default content — subject AND body — for one status.
 *
 * Exported so callers and tests can assert the body copy, not only the subject: the two are
 * branded from the same defaults, and a fix that reaches one but not the other leaves the
 * camp name wrong in the text the applicant actually reads.
 */
export function applicationStatusDefaults(
  status: ApplicationStatusProps["status"],
  campName?: string,
): EmailTemplateContent {
  return getStatusDefaults(campName)[status];
}

export function applicationStatusSubject(status: ApplicationStatusProps["status"], campName?: string): string {
  return applicationStatusDefaults(status, campName).subject;
}

export function ApplicationStatusEmail({
  firstName,
  status,
  interviewLink,
  replyToSchedule,
  paymentLink,
  rejectionReason: _rejectionReason,
  whatsappUrl,
  meownualUrl,
  instagramUrl,
  instagramHandle,
  classifiedsUrl,
  content,
  baseContent,
  campName,
}: ApplicationStatusProps) {
  const c = content ?? getStatusDefaults(campName)[status];
  const vars: Record<string, string> = { firstName };
  if (interviewLink) vars.interviewLink = interviewLink;
  if (paymentLink) vars.paymentLink = paymentLink;

  return (
    <BaseTemplate preview={interpolateVariables(c.previewText || c.subject, vars)} baseContent={baseContent}>
      <Text style={styles.heading}>{interpolateVariables(c.heading, vars)}</Text>

      {renderEmailBody(c.body, vars)}

      {/* Invite-specific: schedule CTA or reply instruction */}
      {status === "invite_sent" && (
        <>
          {replyToSchedule ? (
            <Section style={styles.highlight}>
              <Text style={{ ...styles.paragraph, margin: 0, fontWeight: "bold" }}>How to schedule your call</Text>
              <Text style={{ ...styles.paragraph, marginTop: 8 }}>
                Just reply to this email with a few times you&apos;re available over the next few days and we&apos;ll
                get something on the calendar!
              </Text>
            </Section>
          ) : (
            c.ctaUrl &&
            c.ctaText && (
              <Link href={interpolateVariables(c.ctaUrl, vars)} style={styles.button}>
                {c.ctaText}
              </Link>
            )
          )}

          <Text style={styles.paragraph}>
            <strong>Heads up:</strong> We are looking for self-reliant campers who are excited to participate. If you
            are a virgin burner, please be prepared to discuss your prep plans!
          </Text>
        </>
      )}

      {/* Approved-specific: onboarding steps */}
      {status === "approved" && (
        <>
          <Section style={styles.highlight}>
            <Text style={{ ...styles.paragraph, margin: 0, fontWeight: "bold" }}>Step 1: Pay Your Dues</Text>
            <Text style={{ ...styles.paragraph, marginTop: 8 }}>
              Camp dues are sliding scale. This covers power, showers
              {getCampFeatures().offersMeals ? ", meals," : ""} and our epic camp infrastructure. Don&apos;t forget to
              include the RV/trailer fee if you&apos;re bringing one!
            </Text>
            {paymentLink && (
              <Link href={paymentLink} style={styles.button}>
                Pay Dues Here
              </Link>
            )}
          </Section>

          <Section style={{ ...styles.highlight, marginTop: 16 }}>
            <Text style={{ ...styles.paragraph, margin: 0, fontWeight: "bold" }}>Step 2: Join Camp WhatsApp</Text>
            <Text style={{ ...styles.paragraph, marginTop: 8 }}>
              This is where you&apos;ll chat with campmates, share resources, and get all the important details about
              camping with us this year!
            </Text>
            {whatsappUrl && (
              <Link href={whatsappUrl} style={styles.button}>
                Join WhatsApp Group
              </Link>
            )}
          </Section>

          <Section style={{ ...styles.highlight, marginTop: 16 }}>
            <Text style={{ ...styles.paragraph, margin: 0, fontWeight: "bold" }}>Step 3: Read the camp manual</Text>
            <Text style={{ ...styles.paragraph, marginTop: 8 }}>
              Our operations guide has everything you need to know about shifts, events, and camp life.
            </Text>
            {meownualUrl && (
              <Link href={meownualUrl} style={styles.button}>
                Read the camp manual
              </Link>
            )}
          </Section>

          <Text style={{ ...styles.paragraph, marginTop: 24 }}>
            <strong>Reminders:</strong>
            <br />•
            {getCampFeatures().offersMeals
              ? " You are required to work 1 Kitchen Shift and 1 Dinner Shift"
              : " Complete your required camp shifts (see camp manual)"}
            <br />• Participation in camp events (e.g. Friday) and Strike is mandatory
            <br />• Everyone helps leave no trace!
          </Text>

          {instagramUrl && instagramHandle && (
            <Text style={styles.paragraph}>
              <strong>Optional:</strong> Follow us on Instagram{" "}
              <Link href={instagramUrl} style={{ color: "#4F46E5" }}>
                @{instagramHandle}
              </Link>{" "}
              for updates and camp vibes!
            </Text>
          )}

          {classifiedsUrl && (
            <Text style={styles.paragraph}>
              Also, check out{" "}
              <Link href={classifiedsUrl} style={{ color: "#4F46E5" }}>
                our community classifieds
              </Link>
              . It&apos;s the place to find rideshares, gear swaps, and other camp resources.
            </Text>
          )}
        </>
      )}

      {/* Sign off (all variants) */}
      {c.signOff && (
        <Text style={styles.paragraph}>
          {c.signOff}
          {c.signOffName && (
            <>
              <br />
              {c.signOffName}
            </>
          )}
        </Text>
      )}
    </BaseTemplate>
  );
}
