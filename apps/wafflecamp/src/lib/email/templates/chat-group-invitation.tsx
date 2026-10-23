import { Link, Text } from "@react-email/components";

import { renderCmsBody } from "@/lib/email/render-cms-body";
import type { EmailBaseContent, EmailTemplateContent } from "@/lib/storyblok/email-content";
import { interpolateVariables } from "@/lib/storyblok/email-content";

import { BaseTemplate, styles } from "./base-template";

interface ChatGroupInvitationEmailProps {
  firstName: string;
  groupName: string;
  platform: string;
  description?: string | null;
  inviteLink: string;
  invitedByName?: string;
  /** CMS content — omit or pass null to use hardcoded copy */
  content?: EmailTemplateContent | null;
  baseContent?: EmailBaseContent | null;
}

const platformLabels: Record<string, string> = {
  whatsapp: "WhatsApp",
  telegram: "Telegram",
  discord: "Discord",
  signal: "Signal",
};

export function ChatGroupInvitationEmail({
  firstName,
  groupName,
  platform,
  description,
  inviteLink,
  invitedByName,
  content,
  baseContent,
}: ChatGroupInvitationEmailProps) {
  const platformLabel = platformLabels[platform] || platform;
  const vars = {
    firstName,
    groupName,
    platform,
    platformLabel,
    description: description ?? "",
    inviteLink,
    invitedByName: invitedByName ?? "",
  };

  if (content) {
    return (
      <BaseTemplate
        preview={interpolateVariables(content.previewText || content.subject, vars)}
        baseContent={baseContent}
      >
        <Text style={styles.heading}>{interpolateVariables(content.heading, vars)}</Text>
        {content.body ? renderCmsBody(content.body, vars) : null}
        {description && (
          <div style={styles.highlight}>
            <Text style={{ ...styles.paragraph, margin: 0 }}>{description}</Text>
          </div>
        )}
        {content.ctaText && content.ctaUrl ? (
          <Link href={interpolateVariables(content.ctaUrl, vars)} style={styles.button}>
            {interpolateVariables(content.ctaText, vars)}
          </Link>
        ) : (
          <Link href={inviteLink} style={styles.button}>
            Join on {platformLabel}
          </Link>
        )}
        <Text style={styles.paragraph}>
          If the button doesn&apos;t work, you can copy and paste this link into your browser:
        </Text>
        <Text style={{ ...styles.paragraph, wordBreak: "break-all", fontSize: "14px", color: "#8898aa" }}>
          {inviteLink}
        </Text>
      </BaseTemplate>
    );
  }

  return (
    <BaseTemplate preview={`Join ${groupName} on ${platformLabel}`} baseContent={baseContent}>
      <Text style={styles.heading}>You&apos;re invited to join {groupName}</Text>

      <Text style={styles.paragraph}>Hi {firstName},</Text>

      <Text style={styles.paragraph}>
        {invitedByName
          ? `${invitedByName} has invited you to join the "${groupName}" chat group on ${platformLabel}.`
          : `You've been invited to join the "${groupName}" chat group on ${platformLabel}.`}
      </Text>

      {description && (
        <div style={styles.highlight}>
          <Text style={{ ...styles.paragraph, margin: 0 }}>{description}</Text>
        </div>
      )}

      <Link href={inviteLink} style={styles.button}>
        Join on {platformLabel}
      </Link>

      <Text style={styles.paragraph}>
        If the button doesn&apos;t work, you can copy and paste this link into your browser:
      </Text>
      <Text style={{ ...styles.paragraph, wordBreak: "break-all", fontSize: "14px", color: "#8898aa" }}>
        {inviteLink}
      </Text>
    </BaseTemplate>
  );
}

export default ChatGroupInvitationEmail;
