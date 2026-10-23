// app/admin/page.tsx
import Link from "next/link";
import { PageHeader } from "@playaos/ui";
import { ClipboardList, CreditCard, FileText, Users } from "lucide-react";

import { playaos } from "@/lib/playaos/client";
import { listAll } from "@/lib/playaos/pagination";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const year = new Date().getFullYear();

  const [apps, members, shifts] = await Promise.all([
    listAll((cursor) => playaos.applications.list({ year, cursor })).catch(() => []),
    listAll((cursor) => playaos.members.list({ cursor })).catch(() => []),
    listAll((cursor) => playaos.shifts.list({ year, publishedOnly: true, cursor })).catch(() => []),
  ]);

  const appCounts = {
    pending: apps.filter((a) => a.status === "pending").length,
    inviteSent: apps.filter((a) => a.status === "invite_sent").length,
    interviewed: apps.filter((a) => a.status === "interviewed").length,
    approved: apps.filter((a) => a.status === "approved").length,
    waitlisted: apps.filter((a) => a.status === "waitlisted").length,
    rejected: apps.filter((a) => a.status === "rejected").length,
    total: apps.length,
  };

  const memberCount = members.filter(
    (m) => m.role === "member" || m.role === "admin" || m.role === "super_admin",
  ).length;

  const totalSlots = shifts.reduce((sum, s) => sum + (s.maxSlots ?? 0), 0);
  const filledSlots = shifts.reduce((sum, s) => sum + s.shiftSignups.length, 0);

  const sectionClass =
    "block rounded-lg border border-court/15 bg-white p-4 hover:border-court/30 transition-colors";
  const sectionHeading =
    "mb-2 flex items-center gap-2 text-court/50 text-xs font-medium uppercase tracking-wide";

  return (
    <div>
      <PageHeader title="Dashboard" className="mb-6" titleClassName="font-bold text-2xl text-court" />

      {/* Application funnel */}
      <Link href="/admin/applications" className={sectionClass}>
        <div className={sectionHeading}>
          <ClipboardList className="h-3.5 w-3.5" /> Applications
        </div>
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
          <Stat label="Pending" value={appCounts.pending} />
          <Stat label="Invited" value={appCounts.inviteSent} />
          <Stat label="Interviewed" value={appCounts.interviewed} />
          <Stat label="Approved" value={appCounts.approved} tone="good" />
          <Stat label="Waitlisted" value={appCounts.waitlisted} tone="warn" />
          <Stat label="Rejected" value={appCounts.rejected} tone="muted" />
        </div>
        <p className="mt-2 text-court/40 text-xs">{appCounts.total} total</p>
      </Link>

      <div className="mt-6 grid gap-6 sm:grid-cols-3">
        <Link href="/admin/members" className={sectionClass}>
          <div className={sectionHeading}><Users className="h-3.5 w-3.5" /> Members</div>
          <div className="text-3xl font-bold text-court">{memberCount}</div>
          <p className="text-court/40 text-xs">accepted members</p>
        </Link>

        <Link href="/admin/dues" className={sectionClass}>
          <div className={sectionHeading}><CreditCard className="h-3.5 w-3.5" /> Dues</div>
          <p className="text-court/40 text-xs">Manage dues &amp; payments</p>
        </Link>

        <Link href="/admin/shifts" className={sectionClass}>
          <div className={sectionHeading}><ClipboardList className="h-3.5 w-3.5" /> Shifts</div>
          <div className="text-3xl font-bold text-court">{filledSlots}/{totalSlots}</div>
          <p className="text-court/40 text-xs">slots filled</p>
        </Link>
      </div>

      {/* Quick actions */}
      <div className="mt-6 border-t border-court/15 pt-4">
        <h2 className="font-medium text-sm text-court/50">Quick actions</h2>
        <div className="mt-2 flex flex-wrap gap-2">
          <Link href="/admin/applications" className="btn btn-ghost btn-sm">Review applications</Link>
          <Link href="/admin/announcements" className="btn btn-ghost btn-sm">Send announcement</Link>
          <Link href="/admin/scheduling" className="btn btn-ghost btn-sm">Interview scheduling</Link>
        </div>
      </div>
    </div>
  );
}

function Stat({
  label, value, tone = "default",
}: {
  label: string; value: number; tone?: "default" | "good" | "warn" | "muted";
}) {
  const color =
    tone === "good"
      ? "text-green-700"
      : tone === "warn"
        ? "text-amber-700"
        : tone === "muted"
          ? "text-court/40"
          : "text-court";
  return (
    <div className="text-center">
      <div className={`font-bold text-lg ${color}`}>{value}</div>
      <div className="text-court/40 text-xs">{label}</div>
    </div>
  );
}
