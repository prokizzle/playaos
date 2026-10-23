import { Hr, Text } from "@react-email/components";

import { nl2br } from "@/lib/email/nl2br";
import type { EmailBaseContent, EmailTemplateContent } from "@/lib/storyblok/email-content";
import { interpolateVariables } from "@/lib/storyblok/email-content";

import { BaseTemplate, styles } from "./base-template";

interface KitchenBriefingEmailProps {
  date: string;
  briefingContent: string;
  /** CMS content for heading/intro/sign-off; briefing body stays AI-generated */
  content?: EmailTemplateContent | null;
  baseContent?: EmailBaseContent | null;
}

export function KitchenBriefingEmail({ date, briefingContent, content, baseContent }: KitchenBriefingEmailProps) {
  const vars = { date };

  if (content) {
    return (
      <BaseTemplate
        preview={interpolateVariables(content.previewText || content.subject, vars)}
        baseContent={baseContent}
      >
        <Text style={styles.heading}>{interpolateVariables(content.heading, vars)}</Text>
        {content.body ? (
          <Text style={styles.paragraph}>{interpolateVariables(content.body, vars)}</Text>
        ) : (
          <Text style={styles.paragraph}>
            Good morning! Here&apos;s your AI-generated kitchen prep briefing for {date}.
          </Text>
        )}
        <Hr style={hr} />
        <Text style={briefingStyle}>{nl2br(briefingContent)}</Text>
        <Hr style={hr} />
        {content.signOff ? (
          <Text style={footerNote}>
            {interpolateVariables(content.signOff, vars)}
            {content.signOffName ? ` ${content.signOffName}` : ""}
          </Text>
        ) : (
          <Text style={footerNote}>
            This briefing was auto-generated based on today&apos;s menu and headcount data. Check the admin portal for
            the latest updates.
          </Text>
        )}
      </BaseTemplate>
    );
  }

  return (
    <BaseTemplate preview={`Kitchen prep briefing for ${date}`} baseContent={baseContent}>
      <Text style={styles.heading}>Kitchen Prep Briefing</Text>
      <Text style={styles.paragraph}>
        Good morning! Here&apos;s your AI-generated kitchen prep briefing for {date}.
      </Text>
      <Hr style={hr} />
      <Text style={briefingStyle}>{nl2br(briefingContent)}</Text>
      <Hr style={hr} />
      <Text style={footerNote}>
        This briefing was auto-generated based on today&apos;s menu and headcount data. Check the admin portal for the
        latest updates.
      </Text>
    </BaseTemplate>
  );
}

const hr = {
  borderColor: "#e6ebf1",
  margin: "20px 0",
};

const briefingStyle = {
  fontSize: "14px",
  lineHeight: "22px",
  color: "#1a1a1a",
  fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
};

const footerNote = {
  fontSize: "12px",
  color: "#8898aa",
  fontStyle: "italic",
  marginTop: "16px",
};
