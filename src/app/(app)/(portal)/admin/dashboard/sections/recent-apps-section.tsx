import Link from "next/link";

import { and, eq } from "drizzle-orm";

import { SectionCard } from "@/components/ui/section-card";
import { requireOrgContext } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { applications } from "@/lib/drizzle/schema/schema";
import { logError } from "@/lib/errors/logger";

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
    const year = new Date().getFullYear();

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
      <SectionCard title="Recent Applications">
        {recentApps?.length ? (
          <div className="space-y-3">
            {recentApps.map((app) => {
              const profile = app.profile_userId as { name: string | null; email: string } | null;
              return (
                <div key={app.id} className="flex items-center justify-between">
                  <div>
                    <Link
                      href={`/admin/applications/${app.id}`}
                      className="font-medium text-base-content hover:text-primary hover:underline"
                    >
                      {profile?.name}
                    </Link>
                    <p className="text-base-content/60 text-sm">{profile?.email}</p>
                  </div>
                  <span className={`badge ${statusBadgeClass[app.status ?? "pending"] || "badge-ghost"}`}>
                    {app.status}
                  </span>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-base-content/60">No recent applications.</p>
        )}
        <Link href="/admin/applications" className="mt-4 block text-primary text-sm hover:underline">
          View all applications →
        </Link>
      </SectionCard>
    );
  } catch (error) {
    if (error instanceof Error && error.constructor.name === "AuthError") throw error;
    logError(error, { action: "dashboard.admin.recentApps" });
    return null;
  }
}
