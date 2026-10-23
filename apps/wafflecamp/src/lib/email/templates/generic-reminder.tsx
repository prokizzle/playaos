import { Button, Link, Section, Text } from "@react-email/components";

import { BaseTemplate, styles } from "./base-template";

interface GenericReminderProps {
  firstName: string;
  body: string;
  actionUrl: string;
  actionLabel: string;
}

export function GenericReminderEmail({ firstName, body, actionUrl, actionLabel }: GenericReminderProps) {
  return (
    <BaseTemplate preview={body}>
      <Text style={styles.heading}>Hi {firstName},</Text>
      <Text style={styles.paragraph}>{body}</Text>
      <Button href={actionUrl} style={styles.button}>
        {actionLabel}
      </Button>
      <Section>
        <Text style={styles.paragraph}>
          <Link href={actionUrl}>{actionUrl}</Link>
        </Text>
      </Section>
    </BaseTemplate>
  );
}
