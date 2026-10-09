import { dbAdmin } from "@playa-os/db/client";
import { interviewBookings } from "@playa-os/db/schema";
import { and, eq } from "drizzle-orm";

/** Minimal calendar-export presentation; never exposes a booking in another camp. */
export async function getAdminBooking(orgId: string, id: string) {
  const [booking] = await dbAdmin
    .select({
      id: interviewBookings.id,
      applicationId: interviewBookings.applicationId,
      startsAt: interviewBookings.startsAt,
      endsAt: interviewBookings.endsAt,
      candidateName: interviewBookings.candidateName,
      candidateEmail: interviewBookings.candidateEmail,
      timezone: interviewBookings.candidateTimezone,
    })
    .from(interviewBookings)
    .where(and(eq(interviewBookings.orgId, orgId), eq(interviewBookings.id, id)))
    .limit(1);
  return booking ?? null;
}
