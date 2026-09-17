import { Link, Text } from "react-email";

import { BaseTemplate, styles } from "./base-template";

interface GenericReminderProps {
  firstName: string;
  body: string;
  actionUrl: string;
  actionLabel: string;
  heading?: string;
}

export function GenericReminderEmail({
  firstName,
  body,
  actionUrl,
  actionLabel,
  heading,
}: GenericReminderProps): React.ReactElement {
  return (
    <BaseTemplate preview={body}>
      <Text style={styles.heading}>{heading ?? `Hi ${firstName},`}</Text>
      {heading ? <Text style={styles.paragraph}>Hi {firstName},</Text> : null}
      <Text style={styles.paragraph}>{body}</Text>
      <Link href={actionUrl} style={styles.button}>
        {actionLabel}
      </Link>
    </BaseTemplate>
  );
}
