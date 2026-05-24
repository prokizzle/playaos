import { db } from "@playa-os/db/client";
import { documentSignatures, documents, meetingRsvps, meetings, memberDuesStatus } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { SIGNABLE_DOCUMENT_TYPES } from "@playa-os/portal-data/documents/document-types";
import { hasFutureDate } from "@playa-os/portal-data/meetings/has-future-date";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { AlertTile } from "@playa-os/portal-ui/ui/alert-tile";
import { and, eq, inArray } from "drizzle-orm";
import { AlertTriangle, DollarSign, FileText } from "lucide-react";

export async function NeedsAttentionSection() {
  try {
    const { profileId, orgId } = await requireOrgContext();

    const activeYear = await getActiveYear(orgId);
    const year = activeYear?.year ?? new Date().getFullYear();

    const [duesStatusRow, allRequiredDocs, signedDocs, allMandatoryMeetings, myRsvps] = await Promise.all([
      db
        .select({ hasPaidBaseDues: memberDuesStatus.hasPaidBaseDues })
        .from(memberDuesStatus)
        .where(
          and(
            eq(memberDuesStatus.userId, profileId),
            eq(memberDuesStatus.orgId, orgId),
            eq(memberDuesStatus.year, year),
          ),
        )
        .limit(1)
        .then((rows) => rows[0] ?? null),
      db.query.documents.findMany({
        where: and(
          inArray(documents.documentType, SIGNABLE_DOCUMENT_TYPES),
          eq(documents.isActive, true),
          eq(documents.orgId, orgId),
          eq(documents.year, year),
        ),
        columns: { id: true },
      }),
      db.query.documentSignatures.findMany({
        where: and(eq(documentSignatures.userId, profileId), eq(documentSignatures.orgId, orgId)),
        columns: { documentId: true },
      }),
      db.query.meetings.findMany({
        where: and(
          eq(meetings.isMandatory, true),
          eq(meetings.isActive, true),
          eq(meetings.year, year),
          eq(meetings.orgId, orgId),
        ),
        columns: { id: true },
        with: { meetingDateOptions: { columns: { startsAt: true } } },
      }),
      db.query.meetingRsvps.findMany({
        where: and(eq(meetingRsvps.userId, profileId), eq(meetingRsvps.orgId, orgId)),
        columns: { meetingId: true },
      }),
    ]);

    const hasPaidDues = duesStatusRow?.hasPaidBaseDues === true;

    const signedDocIds = new Set(signedDocs.map((s) => s.documentId));
    const unsignedDocsCount = allRequiredDocs.filter((d) => !signedDocIds.has(d.id)).length;

    const now = new Date();
    const futureMandatoryMeetings = allMandatoryMeetings.filter((m) => hasFutureDate(m.meetingDateOptions, now));
    const rsvpedMeetingIds = new Set(myRsvps.map((r) => r.meetingId));
    const mandatoryWithoutRsvp = futureMandatoryMeetings.filter((m) => !rsvpedMeetingIds.has(m.id)).length;

    const tiles = [
      !hasPaidDues
        ? { icon: DollarSign, iconColor: "error" as const, title: "Dues unpaid", href: "/member/pay-dues" }
        : null,
      unsignedDocsCount > 0
        ? {
            icon: FileText,
            iconColor: "info" as const,
            title: `${unsignedDocsCount} document${unsignedDocsCount > 1 ? "s" : ""} need signing`,
            href: "/member/documents",
          }
        : null,
      mandatoryWithoutRsvp > 0
        ? {
            icon: AlertTriangle,
            iconColor: "warning" as const,
            title: `${mandatoryWithoutRsvp} meeting${mandatoryWithoutRsvp > 1 ? "s" : ""} need RSVP`,
            href: "/member/meetings",
          }
        : null,
    ].filter(Boolean) as Array<{
      icon: typeof DollarSign;
      iconColor: "error" | "info" | "warning";
      title: string;
      href: string;
    }>;

    if (tiles.length === 0) return null;

    return (
      <div>
        <h2 className="mb-2 font-semibold text-base-content/70 text-sm uppercase tracking-wider">Needs attention</h2>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {tiles.map((tile) => (
            <AlertTile
              key={tile.href}
              icon={tile.icon}
              iconColor={tile.iconColor}
              title={tile.title}
              href={tile.href}
            />
          ))}
        </div>
      </div>
    );
  } catch (error) {
    if (error instanceof Error && error.constructor.name === "AuthError") throw error;
    logError(error, { action: "dashboard.member.needsAttention" });
    return (
      <div className="rounded-lg border border-error/20 bg-error/5 p-4 text-error text-sm">
        Unable to load dashboard data. Please refresh the page.
      </div>
    );
  }
}
