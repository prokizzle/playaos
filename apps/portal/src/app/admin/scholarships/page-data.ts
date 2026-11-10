import { dbAdmin } from "@playa-os/db/client";
import { duesPayments, profiles, scholarships } from "@playa-os/db/schema";
import type { PaymentReadScope } from "@playa-os/portal-data/payments/read-scope";
import { tryUsersWithSucceededPayment } from "@playa-os/portal-data/payments/succeeded-payments";
import { and, asc, desc, eq, gt, inArray, isNull, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { listActiveEventParticipantIds } from "@/lib/active-event-participants";

import { duesLinesInScope } from "../payments/dues-lines-scope";

/**
 * Pure data loader for the admin Scholarships page (PLA-814, parity with waffles-admin
 * #328). Extracted from page.tsx so it can be unit-tested without rendering, and so the
 * page can render a graceful banner when the succeeded-payment lookup degrades instead of
 * silently disabling "Mark Used" for everyone.
 */
export interface ScholarshipRow {
  id: string;
  userId: string | null;
  promoCode: string;
  discountAmount: string;
  reason: string | null;
  status: string;
  usedAt: string | null;
  createdAt: string | null;
  profileId: string | null;
  profileName: string | null;
  profileEmail: string | null;
}

export interface AvailableMember {
  id: string;
  name: string | null;
  email: string | null;
}

export interface DiscountApplied {
  id: string;
  description: string | null;
  discount: string | null;
  createdAt: string | null;
  profileName: string | null;
  profileEmail: string | null;
}

export interface ScholarshipStats {
  totalAssigned: number;
  totalUsed: number;
  totalExpired: number;
  totalAmount: number;
  usedAmount: number;
}

export interface AdminScholarshipsData {
  scholarshipRows: ScholarshipRow[];
  availableMembers: AvailableMember[];
  discountsApplied: DiscountApplied[];
  stats: ScholarshipStats;
  /** Member ids (recipients of an assigned scholarship) that have a succeeded payment. */
  usersWithSucceededPayment: Set<string>;
  /** Set when the succeeded-payment lookup failed — render a "couldn't verify" banner. */
  paymentLookupErrorMessage: string | null;
}

/**
 * The scholarships that belong to `scope` (ADR-132, playa-0i3qp.11.2.19): the event's awards, or
 * the year's annual (`event_id IS NULL`) awards, so two same-year events never mix.
 */
export function scholarshipsInScope(scope: PaymentReadScope): SQL {
  return scope.eventId
    ? eq(scholarships.eventId, scope.eventId)
    : (and(eq(scholarships.year, scope.year), isNull(scholarships.eventId)) as SQL);
}

export async function loadAdminScholarshipsData(
  orgId: string,
  scope: PaymentReadScope,
): Promise<AdminScholarshipsData> {
  const scholarshipProfiles = alias(profiles, "scholarship_profiles");
  const scholarshipRows: ScholarshipRow[] = await dbAdmin
    .select({
      id: scholarships.id,
      userId: scholarships.userId,
      promoCode: scholarships.promoCode,
      discountAmount: scholarships.discountAmount,
      reason: scholarships.reason,
      status: scholarships.status,
      usedAt: scholarships.usedAt,
      createdAt: scholarships.createdAt,
      profileId: scholarshipProfiles.id,
      profileName: scholarshipProfiles.name,
      profileEmail: scholarshipProfiles.email,
    })
    .from(scholarships)
    // Scope the profiles join by orgId so cross-tenant userId collisions can't surface
    // another org's profile.
    .leftJoin(
      scholarshipProfiles,
      and(eq(scholarships.userId, scholarshipProfiles.id), eq(scholarshipProfiles.orgId, orgId)),
    )
    .where(and(scholarshipsInScope(scope), eq(scholarships.orgId, orgId)))
    .orderBy(desc(scholarships.createdAt));

  const memberRows = await dbAdmin
    .select({ id: profiles.id, name: profiles.name, email: profiles.email })
    .from(profiles)
    .where(and(inArray(profiles.status, ["approved", "active"]), eq(profiles.orgId, orgId)))
    .orderBy(asc(profiles.name));

  const membersWithScholarship = new Set(scholarshipRows.map((s) => s.profileId).filter(Boolean));
  // An event scholarship needs the member's participation in that event (the writer refuses
  // anyone else), so the picker offers only the event's active participants.
  const eventParticipants = scope.eventId
    ? await listActiveEventParticipantIds(
        orgId,
        scope.eventId,
        memberRows.map((m) => m.id),
      )
    : null;
  const availableMembers = memberRows.filter(
    (m) => !membersWithScholarship.has(m.id) && (!eventParticipants || eventParticipants.has(m.id)),
  );

  const discountProfiles = alias(profiles, "discount_profiles");
  const discountsApplied: DiscountApplied[] = await dbAdmin
    .select({
      id: duesPayments.id,
      description: duesPayments.description,
      discount: duesPayments.discount,
      createdAt: duesPayments.createdAt,
      profileName: discountProfiles.name,
      profileEmail: discountProfiles.email,
    })
    .from(duesPayments)
    .leftJoin(discountProfiles, and(eq(duesPayments.userId, discountProfiles.id), eq(discountProfiles.orgId, orgId)))
    .where(and(duesLinesInScope(scope), eq(duesPayments.orgId, orgId), gt(duesPayments.discount, "0")))
    .orderBy(desc(duesPayments.createdAt));

  const stats: ScholarshipStats = {
    totalAssigned: scholarshipRows.filter((s) => s.status === "assigned").length,
    totalUsed: scholarshipRows.filter((s) => s.status === "used").length,
    totalExpired: scholarshipRows.filter((s) => s.status === "expired").length,
    totalAmount: scholarshipRows.reduce((sum, s) => sum + Number(s.discountAmount), 0),
    usedAmount: scholarshipRows
      .filter((s) => s.status === "used")
      .reduce((sum, s) => sum + Number(s.discountAmount), 0),
  };

  // "Mark Used" is only offered for assigned scholarships, so we only need the
  // succeeded-payment status for those recipients. Degrade gracefully (banner, not a
  // hard failure) if the lookup itself fails.
  const assignedUserIds = scholarshipRows
    .filter((s) => s.status === "assigned" && s.userId)
    .map((s) => s.userId as string);
  const { users: usersWithSucceededPayment, errorMessage: paymentLookupErrorMessage } =
    await tryUsersWithSucceededPayment(dbAdmin, assignedUserIds, orgId);

  return {
    scholarshipRows,
    availableMembers,
    discountsApplied,
    stats,
    usersWithSucceededPayment,
    paymentLookupErrorMessage,
  };
}
