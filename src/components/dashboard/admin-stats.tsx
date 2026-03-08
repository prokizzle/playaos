import { Calendar, DollarSign, FileCheck, Users } from "lucide-react";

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
  };
}

export function AdminStats({ stats }: AdminStatsProps) {
  return (
    <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
      <div className="card bg-base-100 shadow-sm">
        <div className="card-body p-4">
          <div className="flex flex-row items-center justify-between">
            <p className="font-medium text-base-content text-sm">Headcount</p>
            <Users className="h-4 w-4 text-base-content/60" />
          </div>
          <div className="font-bold text-2xl text-base-content">{stats.totalHeadcount}</div>
          <p className="text-base-content/60 text-xs">
            {stats.memberCount} members · {stats.adminCount} admins
          </p>
        </div>
      </div>

      <div className="card bg-base-100 shadow-sm">
        <div className="card-body p-4">
          <div className="flex flex-row items-center justify-between">
            <p className="font-medium text-base-content text-sm">Collected</p>
            <DollarSign className="h-4 w-4 text-base-content/60" />
          </div>
          <div className="font-bold text-2xl text-base-content">${stats.totalCollected.toLocaleString()}</div>
          <p className="text-base-content/60 text-xs">{stats.unpaidMembers} unpaid</p>
        </div>
      </div>

      <div className="card bg-base-100 shadow-sm">
        <div className="card-body p-4">
          <div className="flex flex-row items-center justify-between">
            <p className="font-medium text-base-content text-sm">Documents</p>
            <FileCheck className="h-4 w-4 text-base-content/60" />
          </div>
          <div className="font-bold text-2xl text-base-content">{stats.documentCompletion}%</div>
          <p className="text-base-content/60 text-xs">completion rate</p>
        </div>
      </div>

      <div className="card bg-base-100 shadow-sm">
        <div className="card-body p-4">
          <div className="flex flex-row items-center justify-between">
            <p className="font-medium text-base-content text-sm">Shifts</p>
            <Calendar className="h-4 w-4 text-base-content/60" />
          </div>
          <div className="font-bold text-2xl text-base-content">{stats.upcomingShifts}</div>
          <p className="text-base-content/60 text-xs">upcoming</p>
        </div>
      </div>
    </div>
  );
}
