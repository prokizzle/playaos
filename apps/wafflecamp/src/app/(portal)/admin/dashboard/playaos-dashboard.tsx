import Link from "next/link";

import { PageHeader } from "@/components/page-header";
import { logError } from "@/lib/errors/logger";
import { getPlayaosAdminDashboard } from "@/lib/playaos/admin-dashboard";

export async function PlayaosDashboard() {
  let data: Awaited<ReturnType<typeof getPlayaosAdminDashboard>>;
  try {
    data = await getPlayaosAdminDashboard();
  } catch (error) {
    logError(error, { action: "admin.dashboard" });
    return (
      <div className="space-y-6">
        <PageHeader title="Admin Dashboard" />
        <div role="alert" className="alert alert-error">
          <span>The dashboard is unavailable. Please refresh to try again.</span>
          <a href="/admin/dashboard" className="btn btn-sm">
            Reload dashboard
          </a>
        </div>
      </div>
    );
  }
  const { metrics: m, campName } = data;
  const cards = [
    {
      label: "Campmates",
      value: m.totalHeadcount,
      detail: `${m.memberCount} members · ${m.adminCount} admins`,
      href: "/admin/members",
    },
    { label: "Applications", value: m.pendingApplications, detail: "pending", href: "/admin/applications" },
    {
      label: "Dues collected",
      value: `$${m.totalCollected.toLocaleString()}`,
      detail: `${m.unpaidMembers} members unpaid`,
      href: "/admin/dues",
    },
    { label: "Shifts", value: m.upcomingShifts, detail: "upcoming", href: "/admin/shifts" },
    { label: "Shelters", value: m.availableShelters, detail: "available", href: "/admin/shelters" },
    { label: "Invitations", value: m.openInvites, detail: "campmates not yet invited", href: "/admin/members" },
    {
      label: "Build crew",
      value: m.confirmedBuildWeek,
      detail: "build-week participants",
      href: "/admin/headcounts/build-week",
    },
    { label: "Strike crew", value: m.strikeCrewCount, detail: "strike participants", href: "/admin/headcounts/strike" },
    {
      label: "Important dates",
      value: m.nextUpCount,
      detail: m.nextUpTitle ? `Next: ${m.nextUpTitle}` : "none upcoming",
      href: "/admin/important-dates",
    },
  ];
  return (
    <div className="space-y-6">
      <PageHeader title="Admin Dashboard" subtitle={`${campName} · ${m.year} · Keep the camp moving.`} />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map((card) => (
          <Link
            key={card.label}
            href={card.href}
            className="card bg-base-100 shadow hover:shadow-md focus-visible:outline-2 focus-visible:outline-primary"
          >
            <div className="card-body p-5">
              <h2 className="font-medium text-sm">{card.label}</h2>
              <p className="font-bold text-3xl">{card.value}</p>
              <p className="text-base-content/60 text-sm">{card.detail}</p>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
