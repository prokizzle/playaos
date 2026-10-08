import { dbAdmin } from "@playa-os/db/client";
import { bookingLinks, interviewBookingTokens } from "@playa-os/db/schema";
import { and, desc, eq } from "drizzle-orm";

import { createBookingToken } from "../scheduling/tokens";

/** Committed independently so a delivered link survives application rollback. */
export async function getInvitationBookingUrl(orgId: string, applicationId: string, origin: string) {
  const links = await dbAdmin.query.bookingLinks.findMany({
    where: and(eq(bookingLinks.orgId, orgId), eq(bookingLinks.isActive, true)),
  });
  const link = links.sort(
    (a, b) => Number(b.slug === "interview") - Number(a.slug === "interview") || a.id.localeCompare(b.id),
  )[0];
  if (!link) throw new Error("Configure an active interview booking link before inviting applicants");
  const prior = await dbAdmin.query.interviewBookingTokens.findMany({
    where: and(
      eq(interviewBookingTokens.orgId, orgId),
      eq(interviewBookingTokens.applicationId, applicationId),
      eq(interviewBookingTokens.bookingLinkId, link.id),
    ),
    orderBy: [desc(interviewBookingTokens.createdAt)],
  });
  const active = prior.find((token) => !token.expiresAt || new Date(token.expiresAt).getTime() > Date.now());
  const token =
    active ??
    (await createBookingToken(dbAdmin, orgId, {
      applicationId,
      bookingLinkId: link.id,
      expiresAt: new Date(Date.now() + 30 * 86400000).toISOString(),
    }));
  return `${origin}/schedule/${token.token}`;
}
