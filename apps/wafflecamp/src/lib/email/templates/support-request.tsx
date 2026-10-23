import type { ReactElement } from "react";

import { Text } from "@react-email/components";

import { nl2br } from "@/lib/email/nl2br";

import { BaseTemplate, styles } from "./base-template";

interface SupportRequestEmailProps {
  name: string;
  email: string;
  topic: string;
  message: string;
  device?: string;
  appVersion?: string;
  submittedAt: string;
}

export const SupportRequestEmail = ({
  name,
  email,
  topic,
  message,
  device,
  appVersion,
  submittedAt,
}: SupportRequestEmailProps): ReactElement => {
  return (
    <BaseTemplate preview={`Support request from ${name}`}>
      <Text style={styles.heading}>New Support Request</Text>
      <Text style={styles.paragraph}>
        <strong>Name:</strong> {name}
      </Text>
      <Text style={styles.paragraph}>
        <strong>Email:</strong> {email}
      </Text>
      <Text style={styles.paragraph}>
        <strong>Topic:</strong> {topic}
      </Text>
      {device && (
        <Text style={styles.paragraph}>
          <strong>Device:</strong> {device}
        </Text>
      )}
      {appVersion && (
        <Text style={styles.paragraph}>
          <strong>App version:</strong> {appVersion}
        </Text>
      )}
      <Text style={styles.paragraph}>
        <strong>Submitted:</strong> {submittedAt}
      </Text>
      <Text style={styles.paragraph}>
        <strong>Message:</strong>
      </Text>
      <Text style={styles.highlight}>{nl2br(message)}</Text>
    </BaseTemplate>
  );
};
