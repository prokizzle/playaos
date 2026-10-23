import { Link, Text } from "@react-email/components";

import { renderCmsBody } from "@/lib/email/render-cms-body";
import type { EmailBaseContent, EmailTemplateContent } from "@/lib/storyblok/email-content";
import { interpolateVariables } from "@/lib/storyblok/email-content";

import { BaseTemplate, styles } from "./base-template";

interface MemberChangeNotificationProps {
  memberName: string;
  changeType: string;
  changeDetails: string[];
  profileUrl: string;
  /** CMS content for heading/intro/sign-off; change details and link stay code-driven */
  content?: EmailTemplateContent | null;
  baseContent?: EmailBaseContent | null;
}

/**
 * Admin notification sent when a member changes logistics-related info
 * (shelter, arrival/departure dates, transport mode, etc.).
 */
export function MemberChangeNotificationEmail({
  memberName,
  changeType,
  changeDetails,
  profileUrl,
  content,
  baseContent,
}: MemberChangeNotificationProps) {
  const vars = { memberName, changeType, profileUrl };

  if (content) {
    return (
      <BaseTemplate
        preview={interpolateVariables(content.previewText || content.subject, vars)}
        baseContent={baseContent}
      >
        <Text style={styles.heading}>{interpolateVariables(content.heading, vars)}</Text>
        {content.body ? (
          renderCmsBody(content.body, vars)
        ) : (
          <Text style={styles.paragraph}>
            <strong>{memberName}</strong> made changes to their {changeType.toLowerCase()}:
          </Text>
        )}
        <div style={styles.highlight}>
          {changeDetails.map((detail) => (
            <Text key={detail} style={{ ...styles.paragraph, margin: "4px 0" }}>
              {detail}
            </Text>
          ))}
        </div>
        <Text style={styles.paragraph}>
          <Link href={profileUrl} style={styles.button}>
            View Member Profile
          </Link>
        </Text>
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
    <BaseTemplate preview={`${memberName} updated their ${changeType}`} baseContent={baseContent}>
      <Text style={styles.heading}>Member Update: {changeType}</Text>
      <Text style={styles.paragraph}>
        <strong>{memberName}</strong> made changes to their {changeType.toLowerCase()}:
      </Text>
      <div style={styles.highlight}>
        {changeDetails.map((detail) => (
          <Text key={detail} style={{ ...styles.paragraph, margin: "4px 0" }}>
            {detail}
          </Text>
        ))}
      </div>
      <Text style={styles.paragraph}>
        <Link href={profileUrl} style={styles.button}>
          View Member Profile
        </Link>
      </Text>
    </BaseTemplate>
  );
}
