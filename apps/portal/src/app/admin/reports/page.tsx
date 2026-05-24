import type { JSX } from "react";

import Link from "next/link";

import { requireAdminContext } from "@playa-os/portal-auth/context";
import { BarChart3, ChefHat, ClipboardCheck } from "lucide-react";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Reports | Admin",
  description: "Camp reports and analytics",
};

// Only routes already extracted to apps/portal are linked here. Adding a card
// for a route that isn't yet in apps/portal would render a working tile that
// 404s in production. /admin/logistics + /admin/export get added back when
// SPEC.md T21/T20 ship.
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
];

export default async function ReportsPage(): Promise<JSX.Element> {
  // Enforce admin access (§V.V2). Index page has no DB reads of its own but
  // gates entry to the reports section.
  await requireAdminContext();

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
            className="card bg-base-100 shadow transition-shadow hover:shadow-md"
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
