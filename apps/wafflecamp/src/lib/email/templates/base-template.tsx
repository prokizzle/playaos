import { Body, Container, Head, Html, Img, Link, Preview, Section, Text } from "@react-email/components";
import sanitizeHtml from "sanitize-html";

import type { EmailBaseContent } from "@/lib/storyblok/email-content";
import { EMAIL_BASE_DEFAULTS } from "@/lib/storyblok/email-content";

interface BaseTemplateProps {
  preview: string;
  children: React.ReactNode;
  /** Optional CMS content for header/footer. Falls back to hardcoded defaults when null/undefined. */
  baseContent?: EmailBaseContent | null;
}

export function BaseTemplate({ preview, children, baseContent }: BaseTemplateProps) {
  const base = baseContent ?? EMAIL_BASE_DEFAULTS;

  return (
    <Html>
      <Head />
      <Preview>{preview}</Preview>
      <Body style={main}>
        <Container style={container}>
          <Section style={header}>
            {base.logoImage ? (
              <Img src={base.logoImage} alt={base.logoText} style={logoImgStyle} />
            ) : (
              <Text style={logoTextStyle}>{base.logoText}</Text>
            )}
          </Section>

          <Section style={content}>{children}</Section>

          <Section style={footer}>
            <Text style={footerTextStyle}>{base.footerText}</Text>
            <Link href={base.footerUrl} style={footerLink}>
              {base.footerUrlText}
            </Link>
            {base.unsubscribeUrl && (
              <Text style={unsubscribeStyle}>
                <Link href={base.unsubscribeUrl} style={footerLink}>
                  Unsubscribe
                </Link>
              </Text>
            )}
            <Text style={noreplyTextStyle}>
              <span
                // biome-ignore lint/security/noDangerouslySetInnerHtml: noreplyText is sanitized with sanitize-html before rendering
                dangerouslySetInnerHTML={{
                  __html: sanitizeHtml(base.noreplyText, {
                    allowedTags: ["p", "br", "strong", "em", "a"],
                    allowedAttributes: { a: ["href"] },
                  }),
                }}
              />
            </Text>
          </Section>
        </Container>
      </Body>
    </Html>
  );
}

const main = {
  backgroundColor: "#f6f9fc",
  fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
};

const container = {
  backgroundColor: "#ffffff",
  margin: "0 auto",
  padding: "20px 0 48px",
  marginBottom: "64px",
  maxWidth: "600px",
};

const header = {
  padding: "24px",
  borderBottom: "1px solid #e6ebf1",
  textAlign: "center" as const,
};

const logoImgStyle = {
  maxHeight: "48px",
  width: "auto",
};

const logoTextStyle = {
  fontSize: "24px",
  fontWeight: "bold",
  color: "#1a1a1a",
  margin: 0,
};

const content = {
  padding: "24px",
};

const footer = {
  padding: "24px",
  borderTop: "1px solid #e6ebf1",
  textAlign: "center" as const,
};

const footerTextStyle = {
  color: "#8898aa",
  fontSize: "12px",
  margin: "0 0 8px",
};

const footerLink = {
  color: "#656d78",
  fontSize: "12px",
  textDecoration: "underline",
};

const unsubscribeStyle = {
  margin: "12px 0 0",
};

const noreplyTextStyle = {
  color: "#aab7c4",
  fontSize: "11px",
  margin: "16px 0 0",
  lineHeight: "16px",
};

export const styles = {
  heading: {
    fontSize: "24px",
    fontWeight: "bold",
    color: "#1a1a1a",
    margin: "0 0 16px",
  },
  paragraph: {
    fontSize: "16px",
    lineHeight: "24px",
    color: "#525f7f",
    margin: "0 0 16px",
  },
  button: {
    backgroundColor: "#5469d4",
    borderRadius: "5px",
    color: "#fff",
    fontSize: "16px",
    fontWeight: "bold",
    textDecoration: "none",
    textAlign: "center" as const,
    display: "block",
    padding: "12px 24px",
    margin: "24px 0",
  },
  highlight: {
    backgroundColor: "#f4f4f5",
    padding: "16px",
    borderRadius: "8px",
    margin: "16px 0",
  },
};
