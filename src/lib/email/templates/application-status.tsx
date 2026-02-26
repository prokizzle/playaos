import { Link, Section, Text } from "@react-email/components";

import { getCampFeatures } from "@/config/camp";
import { renderCmsBody } from "@/lib/email/render-cms-body";
import type { EmailBaseContent, EmailTemplateContent } from "@/lib/sanity/email-content";
import { interpolateVariables } from "@/lib/sanity/email-content";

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
  /** CMS content for this specific status variant */
  content?: EmailTemplateContent | null;
  /** CMS base content for header/footer */
  baseContent?: EmailBaseContent | null;
}

// ---------------------------------------------------------------------------
// Per-variant defaults (match seed script content)
// ---------------------------------------------------------------------------

const INVITE_DEFAULTS: EmailTemplateContent = {
  subject: "Schedule your Waffles & House vibe check",
  previewText: "We'd love to chat!",
  heading: "Application Update",
  body: `Hi {{firstName}},

We loved reading your application and would love to "put a face to the name"!

We want to invite you to a short video call. This isn't a corporate interview—it's just a chance for us to get to know you, explain how our camp runs (shifts and camp events), and answer any questions you have about camping with us.`,
  ctaText: "Pick a Time That Works for You",
  ctaUrl: "{{interviewLink}}",
  signOff: "See you on the playa! 🌵",
  signOffName: "",
};

const APPROVED_DEFAULTS: EmailTemplateContent = {
  subject: "Welcome to Waffles & House! 🎉",
  previewText: "You're in! Welcome to the family.",
  heading: "Application Update",
  body: `Hi {{firstName}},

🎉 Welcome to Waffles & House! We're so excited to have you as part of the family! This year's Burn is shaping up to be the sweetest one yet, and we can't wait to butter you up with all the fun!

To secure your spot on the roster, please complete the following steps ASAP.`,
  ctaText: "",
  ctaUrl: "",
  signOff: "We can't wait to see you in the dust!",
  signOffName: "",
};

const WAITLISTED_DEFAULTS: EmailTemplateContent = {
  subject: "Your Waffles & House application update",
  previewText: "Your Waffles & House application update",
  heading: "Application Update",
  body: `Hi {{firstName}},

Thank you so much for taking the time to apply and chat with us. We loved meeting you and truly appreciate your interest in Waffles & House.

We've had an overwhelming number of applicants this year, and while we think you'd be a great fit, we've reached our capacity limit for now. **You're on our waitlist**, and we'll reach out right away if a spot opens up.

In the meantime, keep an eye on your inbox — spots do open up, and we'd love to have you join us.

We hope you have an incredible Burn regardless, and please stop by for a waffle and a dance on playa!`,
  ctaText: "",
  ctaUrl: "",
  signOff: "See you on the playa! 🌵",
  signOffName: "",
};

const REJECTED_DEFAULTS: EmailTemplateContent = {
  subject: "Your Waffles & House application update",
  previewText: "Your Waffles & House application update",
  heading: "Application Update",
  body: `Hi {{firstName}},

Thank you so much for taking the time to apply and chat with us. We truly appreciate your interest in Waffles & House.

We have had an overwhelming number of applicants this year and have to make some very difficult decisions to keep our camp size manageable. Unfortunately, we are unable to offer you a spot in the camp for this year.

This decision is never easy, and often comes down to simple capacity constraints. We hope you have an incredible Burn, and please stop by for a waffle and a dance on playa!`,
  ctaText: "",
  ctaUrl: "",
  signOff: "See you on the playa! 🌵",
  signOffName: "",
};

const STATUS_DEFAULTS: Record<ApplicationStatusProps["status"], EmailTemplateContent> = {
  invite_sent: INVITE_DEFAULTS,
  approved: APPROVED_DEFAULTS,
  waitlisted: WAITLISTED_DEFAULTS,
  rejected: REJECTED_DEFAULTS,
};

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
  content,
  baseContent,
}: ApplicationStatusProps) {
  const c = content ?? STATUS_DEFAULTS[status];
  const vars: Record<string, string> = { firstName };
  if (interviewLink) vars.interviewLink = interviewLink;
  if (paymentLink) vars.paymentLink = paymentLink;

  return (
    <BaseTemplate preview={interpolateVariables(c.previewText || c.subject, vars)} baseContent={baseContent}>
      <Text style={styles.heading}>{interpolateVariables(c.heading, vars)}</Text>

      {renderCmsBody(c.body, vars)}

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
              {getCampFeatures().offersMeals ? ", meals," : ""} and our epic camp infrastructure.
              Don&apos;t forget to include the RV/trailer fee if you&apos;re bringing one!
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

          {instagramUrl && (
            <Text style={styles.paragraph}>
              <strong>Optional:</strong> Follow us on Instagram{" "}
              <Link href={instagramUrl} style={{ color: "#4F46E5" }}>
                @wafflesandhouse
              </Link>{" "}
              for updates and camp vibes!
            </Text>
          )}

          <Text style={styles.paragraph}>
            Also, check out{" "}
            <Link href="https://camp-list.example.com" style={{ color: "#4F46E5" }}>
              Camp List
            </Link>
            , our community classifieds board. It&apos;s the place to find rideshares, gear swaps, and other camp
            resources.
          </Text>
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
