import { Section } from "@react-email/components";
import sanitizeHtml from "sanitize-html";

import { interpolateVariables } from "@/lib/email/email-content";
import { styles } from "@/lib/email/templates/base-template";

const ALLOWED_TAGS = ["p", "br", "strong", "em", "b", "i", "ul", "ol", "li", "a", "h2", "h3"];

const bodyWrapperStyle = {
  fontSize: styles.paragraph.fontSize,
  lineHeight: styles.paragraph.lineHeight,
  color: styles.paragraph.color,
};

/**
 * Render an email body HTML string: interpolate `{{vars}}`, sanitize to a safe
 * tag whitelist, then render inline. Used by every email template that has a
 * configurable body literal.
 */
export function renderEmailBody(body: string, vars: Record<string, string | number>): React.ReactNode {
  const interpolated = interpolateVariables(body, vars);
  const sanitized = sanitizeHtml(interpolated, {
    allowedTags: ALLOWED_TAGS,
    allowedAttributes: { a: ["href"] },
  });

  return (
    <Section style={bodyWrapperStyle}>
      {/* biome-ignore lint/security/noDangerouslySetInnerHtml: Content is sanitized with sanitize-html, only allowing safe tags */}
      <div dangerouslySetInnerHTML={{ __html: sanitized }} />
    </Section>
  );
}
