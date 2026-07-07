import Link from "next/link";

import { dbAdmin } from "@playa-os/db/client";
import { meetingRsvps, meetings } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { hasFutureDate } from "@playa-os/portal-data/meetings/has-future-date";
import { AlertTile } from "@playaos/ui-kit";
import { and, eq } from "drizzle-orm";

import { withSectionBoundary } from "../lib/with-section-boundary";
import { resolveActiveYear } from "../queries/active-year";
import { fetchRequiredAndSignedDocs } from "../queries/documents";
import { hasPaidBaseDues } from "../queries/dues";
import { selectNeedsAttentionTiles } from "../selectors/needs-attention-tiles";
import { mapPendingDocuments } from "../selectors/pending-documents";

export function NeedsAttentionSection() {
  return withSectionBoundary("dashboard.member.needsAttention", async () => {
    const { profileId, orgId } = await requireOrgContext();
    const { year } = await resolveActiveYear(orgId);

    const [hasPaidDues, { required, signed }, allMandatoryMeetings, myRsvps] = await Promise.all([
      hasPaidBaseDues(profileId, orgId, year),
      fetchRequiredAndSignedDocs(profileId, orgId, year),
      dbAdmin.query.meetings.findMany({
        where: and(
          eq(meetings.isMandatory, true),
          eq(meetings.isActive, true),
          eq(meetings.year, year),
          eq(meetings.orgId, orgId),
        ),
        columns: { id: true },
        with: { meetingDateOptions: { columns: { startsAt: true } } },
      }),
      dbAdmin.query.meetingRsvps.findMany({
        where: and(eq(meetingRsvps.userId, profileId), eq(meetingRsvps.orgId, orgId)),
        columns: { meetingId: true },
      }),
    ]);

    const { pendingDocuments } = mapPendingDocuments(required, signed);
    const now = new Date();
    const rsvpedIds = new Set(myRsvps.map((r) => r.meetingId));
    const mandatoryWithoutRsvpCount = allMandatoryMeetings
      .filter((m) => hasFutureDate(m.meetingDateOptions, now))
      .filter((m) => !rsvpedIds.has(m.id)).length;

    const tiles = selectNeedsAttentionTiles({
      hasPaidDues,
      unsignedDocsCount: pendingDocuments.length,
      mandatoryWithoutRsvpCount,
    });
    if (tiles.length === 0) return null;

    return (
      <div>
        <h2 className="mb-2 font-semibold text-base-content/70 text-sm uppercase tracking-wider">Needs attention</h2>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {tiles.map((tile) => (
            <AlertTile key={tile.href} asChild icon={tile.icon} tone={tile.iconColor} title={tile.title}>
              <Link href={tile.href} />
            </AlertTile>
          ))}
        </div>
      </div>
    );
  });
}
