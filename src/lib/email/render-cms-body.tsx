import { Section } from "@react-email/components";
import sanitizeHtml from "sanitize-html";

import { styles } from "@/lib/email/templates/base-template";
import { interpolateVariables } from "@/lib/storyblok/email-content";

const ALLOWED_TAGS = ["p", "br", "strong", "em", "b", "i", "ul", "ol", "li", "a", "h2", "h3"];

const bodyWrapperStyle = {
  fontSize: styles.paragraph.fontSize,
  lineHeight: styles.paragraph.lineHeight,
  color: styles.paragraph.color,
};

/**
 * Render CMS body HTML with variable interpolation and sanitization.
 *
 * The body is an HTML string from Storyblok's richtext field (via `blokRichText()`).
 * Variables are interpolated, HTML is sanitized to email-safe tags, then rendered inline.
 */
export function renderCmsBody(body: string, vars: Record<string, string | number>): React.ReactNode {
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
