import { Text } from "@react-email/components";

import { renderCmsBody } from "@/lib/email/render-cms-body";
import type { EmailBaseContent, EmailTemplateContent } from "@/lib/storyblok/email-content";
import { interpolateVariables } from "@/lib/storyblok/email-content";

import { BaseTemplate, styles } from "./base-template";

interface ApplicationReceivedProps {
  firstName: string;
  /** CMS content — omit or pass null to use hardcoded defaults */
  content?: EmailTemplateContent | null;
  /** CMS base content for header/footer */
  baseContent?: EmailBaseContent | null;
}

const DEFAULTS: EmailTemplateContent = {
  subject: "We received your application!",
  previewText: "We received your application!",
  heading: "We received your application! 🧇",
  body: `Hi {{firstName}},

Thanks for applying to join Waffles & House for this year's burn!

We have received your application and it is currently sitting in our review queue. We know waiting is the hardest part, but we are a volunteer-run "dusty family" reviewing these carefully to ensure we build the best possible crew.

**What happens next?**
Our Membership team is reviewing applications in batches. If we think you might be a good fit, you'll receive an email inviting you to schedule a quick Intro / Vibe Check video call.

In the meantime, start dreaming of syrup and basslines.`,
  ctaText: "",
  ctaUrl: "",
  signOff: "Cheers,",
  signOffName: "The Waffles & House Team",
};

/**
 * Email sent immediately after an application is submitted.
 * Per NotebookLM: "Submission Receipt Email"
 */
export function ApplicationReceivedEmail({ firstName, content, baseContent }: ApplicationReceivedProps) {
  const c = content ?? DEFAULTS;
  const vars = { firstName };

  return (
    <BaseTemplate preview={interpolateVariables(c.previewText || c.subject, vars)} baseContent={baseContent}>
      <Text style={styles.heading}>{interpolateVariables(c.heading, vars)}</Text>

      {renderCmsBody(c.body, vars)}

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
