import { Section, Text } from "@react-email/components";
import sanitizeHtml from "sanitize-html";

import { nl2br } from "@/lib/email/nl2br";
import { renderCmsBody } from "@/lib/email/render-cms-body";
import type { EmailBaseContent, EmailTemplateContent } from "@/lib/storyblok/email-content";
import { interpolateVariables } from "@/lib/storyblok/email-content";

import { BaseTemplate, styles } from "./base-template";

interface BroadcastEmailProps {
  firstName: string;
  subject: string;
  body: string;
  /** CMS wrapper (heading, intro, sign-off); body is admin-composed */
  content?: EmailTemplateContent | null;
  baseContent?: EmailBaseContent | null;
}

const contentStyles = {
  container: {
    color: "#333",
    fontSize: "16px",
    lineHeight: "1.6",
  },
};

// Sanitize HTML to prevent XSS while allowing basic formatting
function sanitizeContent(html: string): string {
  return sanitizeHtml(html, {
    allowedTags: ["b", "i", "strong", "em", "p", "br", "ul", "ol", "li", "h2", "h3"],
    allowedAttributes: {},
  });
}

export function BroadcastEmail({ firstName, subject, body, content, baseContent }: BroadcastEmailProps) {
  const processedBody = body.replace(/\{\{first_name\}\}/g, firstName);
  const vars = { firstName, subject, body: processedBody };
  const isHtml = /<[^>]+>/.test(body);

  if (content) {
    return (
      <BaseTemplate
        preview={interpolateVariables(content.previewText || content.subject || subject, vars)}
        baseContent={baseContent}
      >
        <Text style={styles.heading}>{interpolateVariables(content.heading || subject, vars)}</Text>
        {content.body ? (
          <Section style={contentStyles.container}>{renderCmsBody(content.body, vars)}</Section>
        ) : (
          <Text style={styles.paragraph}>Hi {firstName},</Text>
        )}
        {isHtml ? (
          <Section style={contentStyles.container}>
            {/* biome-ignore lint/security/noDangerouslySetInnerHtml: Content is sanitized with sanitize-html, only allowing safe tags */}
            <div dangerouslySetInnerHTML={{ __html: sanitizeContent(processedBody) }} />
          </Section>
        ) : (
          processedBody.split("\n\n").map((paragraph) => (
            <Text key={paragraph.slice(0, 50)} style={styles.paragraph}>
              {nl2br(paragraph)}
            </Text>
          ))
        )}
        {content.signOff && (
          <Text style={styles.paragraph}>
            {interpolateVariables(content.signOff, vars)}
            {content.signOffName ? ` ${content.signOffName}` : ""}
          </Text>
        )}
      </BaseTemplate>
    );
  }

  return (
    <BaseTemplate preview={subject} baseContent={baseContent}>
      <Text style={styles.heading}>{subject}</Text>

      <Text style={styles.paragraph}>Hi {firstName},</Text>

      {isHtml ? (
        <Section style={contentStyles.container}>
          {/* biome-ignore lint/security/noDangerouslySetInnerHtml: Content is sanitized with sanitize-html, only allowing safe tags */}
          <div dangerouslySetInnerHTML={{ __html: sanitizeContent(processedBody) }} />
        </Section>
      ) : (
        processedBody.split("\n\n").map((paragraph) => (
          <Text key={paragraph.slice(0, 50)} style={styles.paragraph}>
            {nl2br(paragraph)}
          </Text>
        ))
      )}
    </BaseTemplate>
  );
}
