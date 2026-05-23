import { StatCard } from "@playa-os/portal-ui/ui/stat-card";
import { Calendar, DollarSign, FileCheck, Home, Mail, Users } from "lucide-react";

interface AdminStatsProps {
  stats: {
    totalHeadcount: number;
    memberCount: number;
    adminCount: number;
    pendingApplications: number;
    totalCollected: number;
    unpaidMembers: number;
    documentCompletion: number;
    upcomingShifts: number;
    availableShelters: number;
    openInvites: number;
  };
}

export function AdminStats({ stats }: AdminStatsProps) {
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
      <StatCard
        icon={Users}
        label="Members"
        value={String(stats.totalHeadcount)}
        sub={`${stats.memberCount} members · ${stats.adminCount} admins`}
      />
      <StatCard icon={FileCheck} label="Applications" value={String(stats.pendingApplications)} sub="pending" />
      <StatCard
        icon={DollarSign}
        label="Dues collected"
        value={`$${stats.totalCollected >= 1000 ? `${(stats.totalCollected / 1000).toFixed(1)}k` : stats.totalCollected.toLocaleString()}`}
        sub={`${stats.unpaidMembers} unpaid`}
      />
      <StatCard icon={Calendar} label="Shifts" value={String(stats.upcomingShifts)} sub="upcoming" />
      <StatCard icon={Home} label="Shelters" value={String(stats.availableShelters)} sub="available" />
      <StatCard icon={Mail} label="Uninvited" value={String(stats.openInvites)} sub="not yet invited" />
    </div>
  );
}
