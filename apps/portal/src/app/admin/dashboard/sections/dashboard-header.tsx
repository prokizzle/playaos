import Link from "next/link";

import { dbAdmin } from "@playa-os/db/client";
import { campYears, profiles } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { getCampBranding } from "@playa-os/portal-data/config/camp";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { Button, PageHeader } from "@playaos/ui-kit";
import { and, eq } from "drizzle-orm";
import { Download, Mail } from "lucide-react";

/**
 * Dashboard page header (PLA-781). Renders the camp greeting + days-to-gate countdown as the
 * PageHeader subtitle and the Export / Send-broadcast actions — replacing the old gradient
 * WelcomeBanner. PageHeader owns the <h1>, so `title` is a plain string.
 */
export async function DashboardHeader() {
  try {
    const { orgId, profileId } = await requireOrgContext();
    const [profile, activeYear] = await Promise.all([
      dbAdmin.query.profiles.findFirst({
        where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
        columns: { firstName: true },
      }),
      getActiveYear(orgId),
    ]);
    const firstName = profile?.firstName || "Admin";
    const campName = getCampBranding().name;
    let daysToGate: number | null = null;
    if (activeYear) {
      const campYear = await dbAdmin.query.campYears.findFirst({
        where: and(eq(campYears.year, activeYear.year), eq(campYears.orgId, orgId)),
        columns: { startedAt: true },
      });
      if (campYear?.startedAt) {
        const start = new Date(campYear.startedAt);
        const now = new Date();
        daysToGate = Math.max(0, Math.ceil((start.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)));
      }
    }
    const subtitle = `Hi, ${firstName}${daysToGate !== null ? ` · ${daysToGate} days to gate` : ""} · ${campName}`;

    return (
      <PageHeader
        title="Dashboard"
        subtitle={subtitle}
        actions={
          <>
            <Button asChild variant="outline" size="sm" className="gap-1">
              <Link href="/admin/reports">
                <Download className="h-4 w-4" />
                Export
              </Link>
            </Button>
            <Button asChild variant="primary" size="sm" className="gap-1">
              <Link href="/admin/email">
                <Mail className="h-4 w-4" />
                Send broadcast
              </Link>
            </Button>
          </>
        }
      />
    );
  } catch (error) {
    if (error instanceof Error && error.constructor.name === "AuthError") throw error;
    logError(error, { action: "dashboard.admin.header" });
    return (
      <div className="rounded-lg border border-error/20 bg-error/5 p-4 text-error text-sm">
        Unable to load dashboard data. Please refresh the page.
      </div>
    );
  }
}
