import { and, eq, gte, inArray, lte } from "drizzle-orm";

import { LiabilityAlerts } from "@/components/admin/liability-alerts";
import { requireOrgContext } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { documentSignatures, documents, memberCampYears, profiles } from "@/lib/drizzle/schema/schema";
import { logError } from "@/lib/errors/logger";

export async function LiabilitySection() {
  try {
    const { orgId } = await requireOrgContext();
    const year = new Date().getFullYear();
    const today = new Date().toISOString().split("T")[0];
    const twoDaysFromNow = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString().split("T")[0];

    const arrivingCampYears = await db
      .select({ userId: memberCampYears.userId, arrivalDate: memberCampYears.arrivalDate })
      .from(memberCampYears)
      .where(
        and(
          eq(memberCampYears.orgId, orgId),
          eq(memberCampYears.year, year),
          gte(memberCampYears.arrivalDate, today),
          lte(memberCampYears.arrivalDate, twoDaysFromNow),
        ),
      );

    if (arrivingCampYears.length === 0) return null;

    const arrivingUserIds = arrivingCampYears.map((cy) => cy.userId);
    const arrivalDateMap = new Map(arrivingCampYears.map((cy) => [cy.userId, cy.arrivalDate]));

    const [arrivingProfiles, requiredDocs] = await Promise.all([
      db
        .select({ id: profiles.id, name: profiles.name, email: profiles.email, phone: profiles.phone })
        .from(profiles)
        .where(
          and(
            eq(profiles.orgId, orgId),
            inArray(profiles.role, ["member", "admin", "super_admin"]),
            inArray(profiles.id, arrivingUserIds),
          ),
        ),
      db
        .select({ id: documents.id, name: documents.name })
        .from(documents)
        .where(
          and(
            eq(documents.orgId, orgId),
            eq(documents.documentType, "required"),
            eq(documents.isActive, true),
            eq(documents.year, year),
          ),
        ),
    ]);

    const arrivingMembers = arrivingProfiles.map((p) => ({
      ...p,
      arrival_date: arrivalDateMap.get(p.id) ?? null,
    }));

    const arrivingIds = arrivingMembers.map((m) => m.id);
    const signatures =
      arrivingIds.length > 0
        ? await db
            .select({ documentId: documentSignatures.documentId, userId: documentSignatures.userId })
            .from(documentSignatures)
            .where(inArray(documentSignatures.userId, arrivingIds))
        : [];

    const signatureSet = new Set(signatures.map((s) => `${s.userId}:${s.documentId}`));
    const liabilityAlerts = arrivingMembers
      .map((member) => {
        const unsignedDocs = requiredDocs
          .filter((doc) => !signatureSet.has(`${member.id}:${doc.id}`))
          .map((doc) => doc.name ?? "");

        if (unsignedDocs.length === 0) return null;

        const arrivalDateStr = member.arrival_date;
        if (!arrivalDateStr) return null;

        const arrivalDate = new Date(arrivalDateStr);
        const todayDate = new Date(today);
        const daysUntil = Math.ceil((arrivalDate.getTime() - todayDate.getTime()) / (1000 * 60 * 60 * 24));

        return {
          user_id: member.id,
          name: member.name ?? "",
          email: member.email,
          phone: member.phone,
          arrival_date: arrivalDateStr,
          days_until_arrival: daysUntil,
          urgency: daysUntil === 0 ? "arriving_today" : daysUntil === 1 ? "arriving_tomorrow" : "arriving_soon",
          unsigned_documents: unsignedDocs,
        };
      })
      .filter(Boolean) as {
      user_id: string;
      name: string;
      email: string;
      phone: string | null;
      arrival_date: string;
      days_until_arrival: number;
      urgency: "arriving_today" | "arriving_tomorrow" | "arriving_soon";
      unsigned_documents: string[];
    }[];

    if (liabilityAlerts.length === 0) return null;

    return <LiabilityAlerts alerts={liabilityAlerts} />;
  } catch (error) {
    if (error instanceof Error && error.constructor.name === "AuthError") throw error;
    logError(error, { action: "dashboard.admin.liability" });
    return null;
  }
}
