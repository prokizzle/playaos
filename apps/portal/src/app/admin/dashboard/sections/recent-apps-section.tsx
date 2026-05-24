import Link from "next/link";

import { db } from "@playa-os/db/client";
import { applications } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { TableSection } from "@playa-os/portal-ui/ui/table-section";
import { and, eq } from "drizzle-orm";

const statusBadgeClass: Record<string, string> = {
  pending: "badge-warning",
  invite_sent: "badge-info",
  interview_scheduled: "badge-primary",
  approved: "badge-success",
  waitlisted: "badge-neutral",
  rejected: "badge-error",
};

export async function RecentAppsSection() {
  try {
    const { orgId } = await requireOrgContext();
    const activeYear = await getActiveYear(orgId);
    const year = activeYear?.year ?? new Date().getFullYear();
    const recentApps = await db.query.applications.findMany({
      where: and(eq(applications.orgId, orgId), eq(applications.year, year)),
      orderBy: (a, { desc }) => [desc(a.submittedAt)],
      limit: 5,
      with: {
        profile_userId: {
          columns: { name: true, email: true },
        },
      },
    });
    return (
      <TableSection
        title="Recent applications"
        subtitle="Most recent"
        actions={
          <Link href="/admin/applications" className="text-primary text-sm hover:underline">
            View all →
          </Link>
        }
      >
        {recentApps?.length ? (
          <table className="table w-full">
            <thead>
              <tr className="text-left font-semibold text-base-content/55 text-xs uppercase tracking-wider">
                <th className="pb-2">Applicant</th>
                <th className="hidden pb-2 sm:table-cell">Email</th>
                <th className="pb-2">Status</th>
              </tr>
            </thead>
            <tbody>
              {recentApps.map((app) => {
                const profile = app.profile_userId as { name: string | null; email: string } | null;
                return (
                  <tr key={app.id} className="border-base-300 border-t">
                    <td className="py-2.5 text-sm">
                      <Link href={`/admin/applications/${app.id}`} className="font-medium hover:text-primary">
                        {profile?.name ?? "Unknown"}
                      </Link>
                    </td>
                    <td className="hidden py-2.5 text-base-content/60 text-sm sm:table-cell">{profile?.email}</td>
                    <td className="py-2.5">
                      <span className={`badge badge-sm ${statusBadgeClass[app.status ?? "pending"] || "badge-ghost"}`}>
                        {app.status ?? "pending"}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <div className="px-6 py-4">
            <p className="text-base-content/60 text-sm">No recent applications.</p>
          </div>
        )}
      </TableSection>
    );
  } catch (error) {
    if (error instanceof Error && error.constructor.name === "AuthError") throw error;
    logError(error, { action: "dashboard.admin.recentApps" });
    return (
      <div className="rounded-lg border border-error/20 bg-error/5 p-4 text-error text-sm">
        Unable to load dashboard data. Please refresh the page.
      </div>
    );
  }
}
