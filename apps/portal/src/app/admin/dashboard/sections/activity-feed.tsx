import { db } from "@playa-os/db/client";
import { applications, payments } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { ActivityItem } from "@playa-os/portal-ui/ui/activity-item";
import { CardSection } from "@playa-os/portal-ui/ui/card-section";
import { and, desc, eq } from "drizzle-orm";
import { CreditCard, UserPlus } from "lucide-react";

function timeAgo(date: Date): string {
  const seconds = Math.floor((Date.now() - date.getTime()) / 1000);
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

interface FeedItem {
  icon: typeof UserPlus;
  title: string;
  meta?: string;
  time: string;
  sortDate: Date;
}

export async function ActivityFeed() {
  try {
    const { orgId } = await requireOrgContext();
    const activeYear = await getActiveYear(orgId);
    const year = activeYear?.year ?? new Date().getFullYear();
    const [recentApps, recentPayments] = await Promise.all([
      db.query.applications.findMany({
        where: and(eq(applications.orgId, orgId), eq(applications.year, year)),
        orderBy: [desc(applications.submittedAt)],
        limit: 5,
        with: { profile_userId: { columns: { name: true } } },
      }),
      db.query.payments.findMany({
        where: and(eq(payments.orgId, orgId), eq(payments.paymentStatus, "paid")),
        orderBy: [desc(payments.createdAt)],
        limit: 5,
        with: { profile: { columns: { name: true } } },
      }),
    ]);
    const items: FeedItem[] = [];
    for (const app of recentApps) {
      const profile = app.profile_userId as { name: string | null } | null;
      const appDate = new Date(app.submittedAt ?? app.createdAt ?? Date.now());
      items.push({
        icon: UserPlus,
        title: `${profile?.name ?? "Unknown"} submitted application`,
        meta: app.status ?? undefined,
        time: timeAgo(appDate),
        sortDate: appDate,
      });
    }
    for (const pay of recentPayments) {
      const profile = pay.profile as { name: string | null } | null;
      const payDate = new Date(pay.createdAt ?? Date.now());
      const rawAmount = pay.amount != null ? Number(pay.amount) : null;
      const amountDisplay = rawAmount != null && !Number.isNaN(rawAmount) ? `$${rawAmount.toLocaleString()}` : "";
      items.push({
        icon: CreditCard,
        title: `${profile?.name ?? "Unknown"} paid dues${amountDisplay ? ` (${amountDisplay})` : ""}`,
        meta: pay.paymentMethod ?? undefined,
        time: timeAgo(payDate),
        sortDate: payDate,
      });
    }
    items.sort((a, b) => b.sortDate.getTime() - a.sortDate.getTime());
    return (
      <CardSection title="Activity">
        {items.length > 0 ? (
          <div className="divide-y divide-base-300">
            {items.slice(0, 5).map((item) => (
              <ActivityItem
                key={`${item.sortDate.getTime()}-${item.title}`}
                icon={item.icon}
                title={item.title}
                meta={item.meta}
                time={item.time}
              />
            ))}
          </div>
        ) : (
          <p className="text-base-content/60 text-sm">No recent activity.</p>
        )}
      </CardSection>
    );
  } catch (error) {
    if (error instanceof Error && error.constructor.name === "AuthError") throw error;
    logError(error, { action: "dashboard.admin.activityFeed" });
    return (
      <div className="rounded-lg border border-error/20 bg-error/5 p-4 text-error text-sm">
        Unable to load dashboard data. Please refresh the page.
      </div>
    );
  }
}
