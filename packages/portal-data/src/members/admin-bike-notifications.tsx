import { dbAdmin } from "@playa-os/db/client";
import {
  campYears,
  documentSignatures,
  documents,
  memberCampYears,
  organizations,
  profiles,
  shelterAssignments,
  shelters,
} from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { orgOrigin } from "@playa-os/shared";
import { and, eq, inArray, isNotNull, isNull, ne } from "drizzle-orm";
import { Link, Text } from "react-email";

import { sendEmail } from "../email/client";
import { BaseTemplate, styles } from "../email/templates/base-template";
import { parseWaiverContent } from "../waivers/types";
import { AdminBikeError } from "./admin-bike-error";

async function campOrigin(orgId: string) {
  const org = await dbAdmin.query.organizations.findFirst({ where: eq(organizations.id, orgId) });
  if (!org) throw new AdminBikeError("not_found", "Camp not found");
  return org.customDomain && org.customDomainVerifiedAt ? `https://${org.customDomain}` : orgOrigin(org.slug);
}
function BikeEmail({ firstName, origin, booking }: { firstName: string; origin: string; booking: boolean }) {
  const subject = booking ? "Book your camp bike" : "Will you want a camp bike?";
  return (
    <BaseTemplate preview={subject}>
      <Text style={styles.heading}>{booking ? "Ready to book your camp bike?" : subject}</Text>
      <Text style={styles.paragraph}>Hey {firstName},</Text>
      <Text style={styles.paragraph}>
        {booking
          ? "You told us you want a bike this year — here's the link to reserve one. You'll pick your bike, accept DustJunkie's rental agreement, and they'll follow up to confirm availability and collect your rental + refundable deposit."
          : "We're planning the bike fleet for this year. Could you take 10 seconds to tell us whether you'll want a camp bike at the burn?"}
      </Text>
      <Link href={`${origin}/member/${booking ? "bikes" : "bike-interest"}`} style={styles.button}>
        {booking ? "Book your bike" : "Tell us about bikes"}
      </Link>
      <Text style={styles.paragraph}>{booking ? "See you on playa!" : "Thanks!"}</Text>
    </BaseTemplate>
  );
}
export async function sendBikeBookingLink(orgId: string, memberId: string) {
  const profile = await dbAdmin.query.profiles.findFirst({
    where: and(eq(profiles.orgId, orgId), eq(profiles.id, memberId)),
  });
  if (!profile) throw new AdminBikeError("not_found", "Member profile not found");
  if (!profile.email) throw new AdminBikeError("validation", "That member has no email address on file.");
  const origin = await campOrigin(orgId);
  const result = await sendEmail({
    orgId,
    memberId,
    to: profile.email,
    subject: "Book your camp bike",
    emailType: "member_logistics_notification",
    react: <BikeEmail firstName={profile.firstName?.trim() || "there"} origin={origin} booking />,
  });
  if (!result.success) throw new AdminBikeError("delivery", "Couldn't send the booking link. Try again.");
}

/**
 * Keep the same attendance, profile, shelter and document gates as the survey. The caller supplies
 * the year (ADR-132); it must already exist in `camp_years`.
 */
export async function nudgeBikeInterest(orgId: string, campYear: number) {
  const camp = await dbAdmin.query.campYears.findFirst({
    where: and(eq(campYears.orgId, orgId), eq(campYears.year, campYear)),
  });
  if (!camp) throw new AdminBikeError("validation", `Camp year ${campYear} not found`);
  const year = camp.year;
  const [origin, candidates, confirmed, required] = await Promise.all([
    campOrigin(orgId),
    dbAdmin
      .select({ member: profiles, shelterWizardDone: memberCampYears.shelterWizardDone })
      .from(memberCampYears)
      .innerJoin(profiles, and(eq(profiles.id, memberCampYears.userId), eq(profiles.orgId, orgId)))
      .where(
        and(
          eq(memberCampYears.orgId, orgId),
          eq(memberCampYears.year, year),
          isNull(memberCampYears.wantsBikeRental),
          isNotNull(memberCampYears.attendanceResponse),
          ne(memberCampYears.attendanceResponse, "not_attending"),
          isNotNull(memberCampYears.transportMode),
          eq(profiles.onboardingPasswordDone, true),
        ),
      ),
    dbAdmin
      .select({ userId: shelterAssignments.userId })
      .from(shelterAssignments)
      .innerJoin(shelters, and(eq(shelters.id, shelterAssignments.shelterId), eq(shelters.orgId, orgId)))
      .where(
        and(eq(shelterAssignments.orgId, orgId), eq(shelterAssignments.status, "confirmed"), eq(shelters.year, year)),
      ),
    dbAdmin.query.documents.findMany({
      where: and(
        eq(documents.orgId, orgId),
        eq(documents.year, year),
        eq(documents.isActive, true),
        isNotNull(documents.publishedAt),
        eq(documents.documentType, "required"),
      ),
    }),
  ]);
  const requiredIds = required
    .filter((doc) => {
      const parsed = parseWaiverContent(doc.content);
      return Boolean(
        doc.filePath ||
          doc.externalUrl ||
          (typeof doc.content === "string" ? doc.content.trim() : parsed.success && parsed.data.sections.length),
      );
    })
    .map((doc) => doc.id);
  const signatures = requiredIds.length
    ? await dbAdmin.query.documentSignatures.findMany({
        where: and(eq(documentSignatures.orgId, orgId), inArray(documentSignatures.documentId, requiredIds)),
      })
    : [];
  const signed = new Map<string, Set<string>>();
  for (const signature of signatures) {
    if (!signature.userId) continue;
    const ids = signed.get(signature.userId) ?? new Set<string>();
    ids.add(signature.documentId);
    signed.set(signature.userId, ids);
  }
  const sheltered = new Set(confirmed.map((row) => row.userId));
  const recipients = candidates.filter(
    ({ member: p, shelterWizardDone }) =>
      p.firstName !== null &&
      p.lastName !== null &&
      p.phone !== null &&
      p.emergencyContactName !== null &&
      p.emergencyContactPhone !== null &&
      (p.dietaryRestrictions?.length ?? 0) > 0 &&
      p.tshirtSize !== null &&
      (shelterWizardDone || sheltered.has(p.id)) &&
      requiredIds.every((id) => signed.get(p.id)?.has(id)),
  );
  let sent = 0;
  let failed = 0;
  for (let i = 0; i < recipients.length; i += 10) {
    const results = await Promise.allSettled(
      recipients.slice(i, i + 10).map(async ({ member }) => {
        if (!member.email) return false;
        const result = await sendEmail({
          orgId,
          memberId: member.id,
          to: member.email,
          subject: "Will you want a camp bike?",
          emailType: "member_logistics_notification",
          react: <BikeEmail firstName={member.firstName?.trim() || "there"} origin={origin} booking={false} />,
        });
        if (!result.success)
          logError(new Error(result.error ?? "sendEmail failed"), {
            action: "nudgeBikeInterest.send",
            userId: member.id,
          });
        return result.success;
      }),
    );
    for (const result of results) {
      if (result.status === "fulfilled" && result.value) sent++;
      else {
        failed++;
        if (result.status === "rejected") logError(result.reason, { action: "nudgeBikeInterest.send" });
      }
    }
  }
  return { sent, failed };
}
