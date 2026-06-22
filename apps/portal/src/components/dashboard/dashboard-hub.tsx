import Link from "next/link";

import { StatCard } from "@playaos/ui-kit";
import { Calendar, CalendarDays, DollarSign, FileCheck, Hammer, Home, Mail, Users, Wrench } from "lucide-react";

export interface DashboardHubStats {
  totalHeadcount: number;
  memberCount: number;
  adminCount: number;
  pendingApplications: number;
  totalCollected: number;
  unpaidMembers: number;
  upcomingShifts: number;
  availableShelters: number;
  openInvites: number;
  confirmedBuildWeek: number;
  strikeCrewCount: number;
  nextUpCount: number;
  nextUpTitle: string | null;
}

function formatDues(total: number): string {
  // Guard against a corrupt/NaN sum from upstream so the tile never renders "$NaN" / "$-…".
  if (!Number.isFinite(total) || total < 0) return "$0";
  return `$${total >= 1000 ? `${(total / 1000).toFixed(1)}k` : total.toLocaleString()}`;
}

/**
 * Lightweight admin dashboard hub (PLA-781): every headline metric is a tile, and each tile is
 * a drill-down link. Presentational Server Component — no client interactivity. Replaces the
 * dense AdminStats grid; preserves every metric it showed and adds build-week / strike / next-up
 * tiles. `StatCard` is headless-rooted in a `<div>` with no `href` support, so the whole card is
 * wrapped in `next/link` (valid HTML5 flow content) to make it a drill-down link.
 */
export function DashboardHub({ stats }: { stats: DashboardHubStats }) {
  const tiles = [
    {
      href: "/admin/members",
      icon: Users,
      label: "Members",
      value: String(stats.totalHeadcount),
      sub: `${stats.memberCount} members · ${stats.adminCount} admins`,
    },
    {
      href: "/admin/applications",
      icon: FileCheck,
      label: "Applications",
      value: String(stats.pendingApplications),
      sub: "pending",
    },
    {
      href: "/admin/dues",
      icon: DollarSign,
      label: "Dues collected",
      value: formatDues(stats.totalCollected),
      sub: `${stats.unpaidMembers} unpaid`,
    },
    { href: "/admin/shifts", icon: Calendar, label: "Shifts", value: String(stats.upcomingShifts), sub: "upcoming" },
    {
      href: "/admin/shelters",
      icon: Home,
      label: "Shelters",
      value: String(stats.availableShelters),
      sub: "available",
    },
    {
      href: "/admin/members",
      icon: Mail,
      label: "Uninvited",
      value: String(stats.openInvites),
      sub: "not yet invited",
    },
    // TODO(PLA-782): retarget to /admin/roster/build-week once the build-week roster page lands.
    {
      href: "/admin/headcounts",
      icon: Hammer,
      label: "Build week",
      value: String(stats.confirmedBuildWeek),
      sub: "build crew",
    },
    // TODO(PLA-783): retarget to /admin/roster/strike-crew once the strike roster page lands.
    {
      href: "/admin/headcounts",
      icon: Wrench,
      label: "Strike crew",
      value: String(stats.strikeCrewCount),
      sub: "strike crew",
    },
    // TODO(PLA-784): retarget to /admin/important-dates once the dedicated page lands.
    {
      href: "/admin/settings/dates",
      icon: CalendarDays,
      label: "Important dates",
      value: String(stats.nextUpCount),
      sub: stats.nextUpTitle ? `next: ${stats.nextUpTitle}` : "none upcoming",
    },
  ];

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {tiles.map((tile) => (
        <Link
          key={tile.label}
          href={tile.href}
          className="block rounded-box transition-transform hover:scale-[1.01] focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
        >
          <StatCard icon={tile.icon} label={tile.label} value={tile.value} sub={tile.sub} />
        </Link>
      ))}
    </div>
  );
}
