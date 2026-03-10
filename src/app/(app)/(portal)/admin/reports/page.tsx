import Link from "next/link";

import { BarChart3, ChefHat, ClipboardCheck, FileBarChart, Users } from "lucide-react";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Reports | Admin",
  description: "Camp reports and analytics",
};

const reports = [
  {
    title: "Member Readiness",
    description: "Outstanding tasks and readiness status for all camp members",
    href: "/admin/reports/readiness",
    icon: ClipboardCheck,
    color: "text-primary",
  },
  {
    title: "Headcounts",
    description: "Meals (by day), build week, summer camp, and strike headcounts",
    href: "/admin/headcounts",
    icon: BarChart3,
    color: "text-primary",
  },
  {
    title: "Daily Meals Headcount",
    description: "Breakfast, lunch, and dinner attendance by event phase",
    href: "/admin/reports/meals",
    icon: ChefHat,
    color: "text-secondary",
  },
  {
    title: "Attendance Overview",
    description: "Daily census and arrival/departure tracking",
    href: "/admin/logistics",
    icon: Users,
    color: "text-secondary",
  },
  {
    title: "Kitchen Packet",
    description: "Export comprehensive kitchen planning data",
    href: "/admin/export",
    icon: FileBarChart,
    color: "text-accent",
  },
];

export default function ReportsPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-bold text-3xl">Reports</h1>
        <p className="text-base-content/60">Camp reports and analytics</p>
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {reports.map((report) => (
          <Link
            key={report.href}
            href={report.href}
            className="card border border-base-300 bg-base-100 shadow-sm transition-shadow hover:shadow-md"
          >
            <div className="card-body">
              <div className="flex items-center gap-3">
                <report.icon className={`h-8 w-8 ${report.color}`} />
                <div>
                  <h2 className="card-title text-lg">{report.title}</h2>
                  <p className="text-base-content/60 text-sm">{report.description}</p>
                </div>
              </div>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
