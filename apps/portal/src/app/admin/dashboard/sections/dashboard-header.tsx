import Link from "next/link";

import { dbAdmin } from "@playa-os/db/client";
import { campYears, profiles } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { getOrgName } from "@playa-os/portal-data/config/org-branding";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { Button, PageHeader } from "@playaos/ui-kit";
import { and, eq } from "drizzle-orm";
import { Download, Mail } from "lucide-react";

import { getCampSettingsMap } from "@/app/member/dashboard/queries/camp-settings";
import type { RenderableEventScope } from "@/lib/request-event-scope";

import { DEFAULT_CAMP_TZ, resolveTimeZone } from "../../important-dates/important-dates-helpers";
import { daysUntil, scopeToday } from "../dashboard-scope";

/**
 * Days until the gate opens for the scope (ADR-132): the event's start date on the event path, the
 * camp year's start on the annual path. Null when the scope has no start, or there is no scope.
 */
async function daysToGate(orgId: string, scope: RenderableEventScope | null): Promise<number | null> {
  if (!scope) return null;
  if (scope.kind === "event") {
    if (!scope.event.startDate) return null;
    const settings = await getCampSettingsMap(orgId);
    return daysUntil(scope.event.startDate, scopeToday(scope, resolveTimeZone(settings.timezone, DEFAULT_CAMP_TZ)));
  }
  const campYear = await dbAdmin.query.campYears.findFirst({
    where: and(eq(campYears.year, scope.year), eq(campYears.orgId, orgId)),
    columns: { startedAt: true },
  });
  if (!campYear?.startedAt) return null;
  const start = new Date(campYear.startedAt);
  return Math.max(0, Math.ceil((start.getTime() - Date.now()) / (1000 * 60 * 60 * 24)));
}

/**
 * Dashboard page header (PLA-781). Renders the camp greeting + days-to-gate countdown as the
 * PageHeader subtitle and the Export / Send-broadcast actions — replacing the old gradient
 * WelcomeBanner. PageHeader owns the <h1>, so `title` is a plain string.
 */
export async function DashboardHeader({ scope }: { scope: RenderableEventScope | null }) {
  try {
    const { orgId, profileId } = await requireOrgContext();
    const [profile, campName, gateDays] = await Promise.all([
      dbAdmin.query.profiles.findFirst({
        where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
        columns: { firstName: true },
      }),
      getOrgName(orgId),
      daysToGate(orgId, scope),
    ]);
    const firstName = profile?.firstName || "Admin";
    const subtitle = `Hi, ${firstName}${gateDays !== null ? ` · ${gateDays} days to gate` : ""} · ${campName}`;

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
