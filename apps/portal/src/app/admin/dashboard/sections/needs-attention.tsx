import Link from "next/link";

import { dbAdmin } from "@playa-os/db/client";
import { documentSignatures, documents, memberDuesStatus, profiles, shifts } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { SIGNABLE_DOCUMENT_TYPES } from "@playa-os/portal-data/documents/document-types";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { AlertTile } from "@playaos/ui-kit";
import { and, eq, gte, inArray, sql } from "drizzle-orm";
import type { LucideIcon } from "lucide-react";
import { AlertTriangle, DollarSign, FileText } from "lucide-react";

export async function NeedsAttention() {
  try {
    const { orgId } = await requireOrgContext();
    const activeYear = await getActiveYear(orgId);
    const year = activeYear?.year ?? new Date().getFullYear();
    const [unpaidRow, shiftGapRow, docsRow, memberCountRow, signaturesRow] = await Promise.all([
      dbAdmin
        .select({ count: sql<number>`count(*)` })
        .from(memberDuesStatus)
        .where(
          and(
            eq(memberDuesStatus.hasPaidBaseDues, false),
            eq(memberDuesStatus.orgId, orgId),
            eq(memberDuesStatus.year, year),
          ),
        )
        .then((r) => r[0]),
      // Counts all upcoming shifts — fill-status filtering requires shift signup data
      dbAdmin
        .select({ count: sql<number>`count(*)` })
        .from(shifts)
        .where(
          and(
            eq(shifts.orgId, orgId),
            eq(shifts.year, year),
            gte(shifts.shiftDate, new Date().toISOString().split("T")[0]),
          ),
        )
        .then((r) => r[0]),
      dbAdmin
        .select({ count: sql<number>`count(*)` })
        .from(documents)
        .where(
          and(
            eq(documents.orgId, orgId),
            eq(documents.year, year),
            inArray(documents.documentType, SIGNABLE_DOCUMENT_TYPES),
            eq(documents.isActive, true),
          ),
        )
        .then((r) => r[0]),
      dbAdmin
        .select({ count: sql<number>`count(*)` })
        .from(profiles)
        .where(and(eq(profiles.orgId, orgId), eq(profiles.status, "active")))
        .then((r) => r[0]),
      dbAdmin
        .select({ count: sql<number>`count(*)` })
        .from(documentSignatures)
        .innerJoin(
          documents,
          and(
            eq(documentSignatures.documentId, documents.id),
            eq(documents.orgId, orgId),
            eq(documents.year, year),
            inArray(documents.documentType, SIGNABLE_DOCUMENT_TYPES),
            eq(documents.isActive, true),
          ),
        )
        .innerJoin(
          profiles,
          and(eq(documentSignatures.userId, profiles.id), eq(profiles.orgId, orgId), eq(profiles.status, "active")),
        )
        .where(eq(documentSignatures.orgId, orgId))
        .then((r) => r[0]),
    ]);
    const unpaidCount = Number(unpaidRow?.count ?? 0);
    const upcomingShifts = Number(shiftGapRow?.count ?? 0);
    const docsCount = Number(docsRow?.count ?? 0);
    const memberCount = Number(memberCountRow?.count ?? 0);
    const actualSignatures = Number(signaturesRow?.count ?? 0);
    const expectedSignatures = docsCount * memberCount;
    const unsignedCount = Math.max(0, expectedSignatures - actualSignatures);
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
