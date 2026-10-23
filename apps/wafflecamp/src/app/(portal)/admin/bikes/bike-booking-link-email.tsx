import { Link, Text } from "@react-email/components";

import { getAppUrl } from "@/lib/app-url";
import { BaseTemplate, styles } from "@/lib/email/templates/base-template";

interface BikeBookingLinkEmailProps {
  firstName: string;
}

/**
 * Sent by an admin to nudge an interested member to book their own bike. Since
 * DustJunkie's reservation flow now collects the member's billing details and
 * waiver acceptance directly, the member completes the booking themselves in the
 * portal — an admin can't accept the liability waiver on their behalf.
 */
export function BikeBookingLinkEmail({ firstName }: BikeBookingLinkEmailProps) {
  const bookingUrl = `${getAppUrl()}/member/bikes`;
  return (
    <BaseTemplate preview="Book your camp bike">
      <Text style={styles.heading}>Ready to book your camp bike?</Text>

      <Text style={styles.paragraph}>Hey {firstName},</Text>

      <Text style={styles.paragraph}>
        You told us you want a bike this year — here&apos;s the link to reserve one. You&apos;ll pick your bike, accept
        DustJunkie&apos;s rental agreement, and they&apos;ll follow up to confirm availability and collect your rental +
        refundable deposit.
      </Text>

      <Link href={bookingUrl} style={styles.button}>
        Book your bike
      </Link>

      <Text style={styles.paragraph}>See you on playa!</Text>
    </BaseTemplate>
  );
}
