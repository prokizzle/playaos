import Link from "next/link";

import { db } from "@playa-os/db/client";
import { campYears, profiles } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { getCampBranding } from "@playa-os/portal-data/config/camp";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { Button } from "@playaos/ui-kit";
import { and, eq } from "drizzle-orm";
import { Download, Mail } from "lucide-react";
export async function WelcomeBanner() {
  try {
    const { orgId, profileId } = await requireOrgContext();
    const [profile, activeYear] = await Promise.all([
      db.query.profiles.findFirst({
        where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
        columns: { firstName: true },
      }),
      getActiveYear(orgId),
    ]);
    const firstName = profile?.firstName || "Admin";
    const campName = getCampBranding().name;
    let daysToGate: number | null = null;
    if (activeYear) {
      const campYear = await db.query.campYears.findFirst({
        where: and(eq(campYears.year, activeYear.year), eq(campYears.orgId, orgId)),
        columns: { startedAt: true },
      });
      if (campYear?.startedAt) {
        const start = new Date(campYear.startedAt);
        const now = new Date();
        daysToGate = Math.max(0, Math.ceil((start.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)));
      }
    }
    return (
      <div className="rounded-xl bg-gradient-to-br from-primary/20 to-secondary/20 p-6 sm:p-8">
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="text-base-content/60 text-sm">Welcome back</p>
            <h1 className="font-bold text-2xl sm:text-3xl">Hi, {firstName}!</h1>
            <p className="mt-1 text-base-content/60 text-sm">
              {daysToGate !== null && <>{daysToGate} days to gate · </>}
              {campName}
            </p>
          </div>
          <div className="hidden gap-2 sm:flex">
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
          </div>
        </div>
      </div>
    );
  } catch (error) {
    if (error instanceof Error && error.constructor.name === "AuthError") throw error;
    logError(error, { action: "dashboard.admin.welcomeBanner" });
    return (
      <div className="rounded-lg border border-error/20 bg-error/5 p-4 text-error text-sm">
        Unable to load dashboard data. Please refresh the page.
      </div>
    );
  }
}
