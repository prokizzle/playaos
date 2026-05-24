import { getCampBranding } from "@playa-os/portal-data/config/camp";
import { Link, Section, Text } from "@react-email/components";

import { BaseTemplate, styles } from "./base-template";

interface DateOptionInfo {
  starts_at: string;
  ends_at?: string;
  location?: string;
}

interface MeetingInvitationProps {
  firstName: string;
  meetingTitle: string;
  meetingDescription?: string;
  dateOptions: DateOptionInfo[];
  isMandatory: boolean;
  rsvpUrl?: string;
}

export function MeetingInvitationEmail({
  firstName,
  meetingTitle,
  meetingDescription,
  dateOptions,
  isMandatory,
  rsvpUrl = `${getCampBranding().appUrl}/member/meetings`,
}: MeetingInvitationProps) {
  return (
    <BaseTemplate preview={`${isMandatory ? "[Required] " : ""}New meeting: ${meetingTitle}`}>
      <Text style={styles.heading}>
        {isMandatory ? "Required Meeting" : "New Meeting"}: {meetingTitle}
      </Text>

      <Text style={styles.paragraph}>Hi {firstName},</Text>

      <Text style={styles.paragraph}>
        {isMandatory
          ? "A mandatory meeting has been scheduled. Please RSVP with your preferred time as soon as possible."
          : "A new meeting has been scheduled. Please RSVP with your preferred time."}
      </Text>

      {meetingDescription && <Text style={styles.paragraph}>{meetingDescription}</Text>}

      <Text style={{ ...styles.paragraph, fontWeight: "bold" }}>Available times:</Text>

      {dateOptions.map((opt) => (
        <Section key={opt.starts_at} style={styles.highlight}>
          <Text style={{ ...styles.paragraph, margin: 0 }}>
            {new Date(opt.starts_at).toLocaleDateString("en-US", {
              weekday: "long",
              month: "long",
              day: "numeric",
              hour: "numeric",
              minute: "2-digit",
            })}
            {opt.ends_at && (
              <>
                {" - "}
                {new Date(opt.ends_at).toLocaleTimeString("en-US", {
                  hour: "numeric",
                  minute: "2-digit",
                })}
              </>
            )}
          </Text>
          {opt.location && (
            <Text style={{ ...styles.paragraph, margin: "4px 0 0", fontSize: "14px" }}>Location: {opt.location}</Text>
          )}
        </Section>
      ))}

      <Link href={rsvpUrl} style={styles.button}>
        RSVP Now
      </Link>

      <Text style={styles.paragraph}>Thank you! 🧇</Text>
    </BaseTemplate>
  );
}
