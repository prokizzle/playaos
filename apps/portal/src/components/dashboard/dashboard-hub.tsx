import Link from "next/link";

import { cardHover, cn, StatCard, staggerContainer, staggerItem } from "@playaos/ui-kit";
import { Calendar, CalendarDays, DollarSign, FileCheck, Hammer, Home, Mail, Users, Wrench } from "lucide-react";

export interface DashboardHubStats {
  totalHeadcount: number;
  memberCount: number;
  adminCount: number;
  /**
   * The selected event's attending participants (ADR-132). Null on the annual path, where the tile
   * shows the org-wide headcount alone.
   */
  attending: { count: number; eventName: string } | null;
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
    stats.attending
      ? {
          href: "/admin/members",
          icon: Users,
          label: `Attending ${stats.attending.eventName}`,
          value: String(stats.attending.count),
          sub: `Org-wide: ${stats.memberCount} members · ${stats.adminCount} admins`,
        }
      : {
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
      // Collected counts every payer's dues lines; unpaid counts members (participants on an event) only.
      label: "Dues collected (all payers)",
      value: formatDues(stats.totalCollected),
      sub: `${stats.unpaidMembers} members unpaid`,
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
    {
      href: "/admin/roster/build-week",
      icon: Hammer,
      label: "Build week",
      value: String(stats.confirmedBuildWeek),
      sub: "build crew",
    },
    {
      href: "/admin/roster/strike-crew",
      icon: Wrench,
      label: "Strike crew",
      value: String(stats.strikeCrewCount),
      sub: "strike crew",
    },
    {
      href: "/admin/important-dates",
      icon: CalendarDays,
      label: "Important dates",
      value: String(stats.nextUpCount),
      sub: stats.nextUpTitle ? `next: ${stats.nextUpTitle}` : "none upcoming",
    },
  ];

  return (
    <div className={cn("grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3", staggerContainer)}>
      {tiles.map((tile) => (
        <Link
          key={tile.label}
          href={tile.href}
          className={cn(
            "block rounded-box focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2",
            staggerItem,
            cardHover,
          )}
        >
          <StatCard icon={tile.icon} label={tile.label} value={tile.value} sub={tile.sub} />
        </Link>
      ))}
    </div>
  );
}
