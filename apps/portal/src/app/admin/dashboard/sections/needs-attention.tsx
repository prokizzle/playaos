import Link from "next/link";

import { dbAdmin } from "@playa-os/db/client";
import { documentSignatures, documents, eventParticipations, profiles, shifts } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { SIGNABLE_DOCUMENT_TYPES } from "@playa-os/portal-data/documents/document-types";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { AlertTile } from "@playaos/ui-kit";
import { and, eq, gte, inArray, type SQL, sql } from "drizzle-orm";
import type { LucideIcon } from "lucide-react";
import { AlertTriangle, DollarSign, FileText } from "lucide-react";

import { getCampSettingsMap } from "@/app/member/dashboard/queries/camp-settings";
import type { RenderableEventScope } from "@/lib/request-event-scope";

import { DEFAULT_CAMP_TZ, resolveTimeZone } from "../../important-dates/important-dates-helpers";
import { scopedCrew, scopedDues } from "../dashboard-queries";
import { scopedRows, scopeToday } from "../dashboard-scope";

function signableDocuments(orgId: string, scope: RenderableEventScope): SQL {
  return and(
    eq(documents.orgId, orgId),
    scopedRows(scope, documents.eventId, documents.year),
    inArray(documents.documentType, SIGNABLE_DOCUMENT_TYPES),
    eq(documents.isActive, true),
  ) as SQL;
}

/**
 * Who is expected to sign (ADR-132): the event's attending participants on the event path, every
 * active profile on the annual path. Returns the expected-signer count and the signatures by them.
 */
async function signatureCounts(orgId: string, scope: RenderableEventScope) {
  const signedDocs = dbAdmin
    .select({ count: sql<number>`count(*)` })
    .from(documentSignatures)
    .innerJoin(documents, and(eq(documentSignatures.documentId, documents.id), signableDocuments(orgId, scope)));

  if (scope.kind === "event") {
    const [crew, [signed]] = await Promise.all([
      scopedCrew(orgId, scope),
      signedDocs
        .innerJoin(
          eventParticipations,
          and(
            eq(eventParticipations.orgId, orgId),
            eq(eventParticipations.eventId, scope.event.id),
            eq(eventParticipations.profileId, documentSignatures.userId),
            eq(eventParticipations.status, "confirmed"),
            eq(eventParticipations.attendanceResponse, "attending"),
          ),
        )
        .where(eq(documentSignatures.orgId, orgId)),
    ]);
    return { signers: crew.attending ?? 0, signatures: Number(signed?.count ?? 0) };
  }

  const [[signers], [signed]] = await Promise.all([
    dbAdmin
      .select({ count: sql<number>`count(*)` })
      .from(profiles)
      .where(and(eq(profiles.orgId, orgId), eq(profiles.status, "active"))),
    signedDocs
      .innerJoin(
        profiles,
        and(eq(documentSignatures.userId, profiles.id), eq(profiles.orgId, orgId), eq(profiles.status, "active")),
      )
      .where(eq(documentSignatures.orgId, orgId)),
  ]);
  return { signers: Number(signers?.count ?? 0), signatures: Number(signed?.count ?? 0) };
}

export async function NeedsAttention({ scope }: { scope: RenderableEventScope }) {
  try {
    const { orgId } = await requireOrgContext();
    const settings = await getCampSettingsMap(orgId);
    // Camp-local today, never the server's UTC date.
    const today = scopeToday(scope, resolveTimeZone(settings.timezone, DEFAULT_CAMP_TZ));
    const [dues, shiftGapRow, docsRow, signatures] = await Promise.all([
      scopedDues(orgId, scope),
      // Counts all upcoming shifts — fill-status filtering requires shift signup data
      dbAdmin
        .select({ count: sql<number>`count(*)` })
        .from(shifts)
        .where(
          and(eq(shifts.orgId, orgId), scopedRows(scope, shifts.eventId, shifts.year), gte(shifts.shiftDate, today)),
        )
        .then((r) => r[0]),
      dbAdmin
        .select({ count: sql<number>`count(*)` })
        .from(documents)
        .where(signableDocuments(orgId, scope))
        .then((r) => r[0]),
      signatureCounts(orgId, scope),
    ]);
    const unpaidCount = dues.unpaidMembers;
    const upcomingShifts = Number(shiftGapRow?.count ?? 0);
    const docsCount = Number(docsRow?.count ?? 0);
    const expectedSignatures = docsCount * signatures.signers;
    const unsignedCount = Math.max(0, expectedSignatures - signatures.signatures);
    const tiles = [
      unpaidCount > 0 && {
        icon: DollarSign,
        iconColor: "warning" as const,
        title: `${unpaidCount} member${unpaidCount === 1 ? "" : "s"} unpaid`,
        href: "/admin/dues",
      },
      upcomingShifts > 0 && {
        icon: AlertTriangle,
        iconColor: "info" as const,
        title: `${upcomingShifts} upcoming shift${upcomingShifts === 1 ? "" : "s"}`,
        href: "/admin/shifts",
      },
      unsignedCount > 0 && {
        icon: FileText,
        iconColor: "info" as const,
        title: `${unsignedCount} document signature${unsignedCount === 1 ? "" : "s"} missing`,
        href: "/admin/documents",
      },
    ].filter((t): t is { icon: LucideIcon; iconColor: "warning" | "info"; title: string; href: string } => Boolean(t));
    if (tiles.length === 0) return null;
    return (
      <div>
        <h2 className="mb-2 font-semibold text-base-content/70 text-sm uppercase tracking-wider">Needs attention</h2>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {tiles.map((tile) => (
            <AlertTile key={tile.title} asChild icon={tile.icon} tone={tile.iconColor} title={tile.title}>
              <Link href={tile.href} />
            </AlertTile>
          ))}
        </div>
      </div>
    );
  } catch (error) {
    if (error instanceof Error && error.constructor.name === "AuthError") throw error;
    logError(error, { action: "dashboard.admin.needsAttention" });
    return (
      <div className="rounded-lg border border-error/20 bg-error/5 p-4 text-error text-sm">
        Unable to load dashboard data. Please refresh the page.
      </div>
    );
  }
}
