import Link from "next/link";
import { redirect } from "next/navigation";

import { ArrowLeft } from "lucide-react";

import { PageHeader } from "@/components/page-header";
import { type EngagementMemberRow, getPlayaos } from "@/lib/playaos";
import { getMemberToken } from "@/lib/playaos/token";

import { EngagementFunnel } from "./engagement-funnel";
import { EngagementTabs } from "./engagement-tabs";

export default async function EngagementPage() {
  const memberToken = await getMemberToken();
  if (!memberToken) {
    redirect("/login");
  }

  let members: EngagementMemberRow[];
  try {
    members = await getPlayaos(memberToken).reports.getEngagement();
  } catch {
    return (
      <div className="space-y-6">
        <PageHeader title="Member Engagement" subtitle="Login, RSVP, and payment progression" />
        <div className="alert alert-error">Failed to load engagement data. Please try again later.</div>
      </div>
    );
  }

  const total = members.length;
  const loggedIn = members.filter((m) => m.has_logged_in).length;
  const attending = members.filter((m) => m.attendance_response === "attending").length;
  const paidDues = members.filter((m) => m.has_paid_base_dues).length;

  const normalizedMembers = members.map((m) => ({
    user_id: m.user_id ?? "",
    name: m.name ?? "Unknown",
    email: m.email ?? null,
    member_status: m.member_status ?? "pending",
    attendance_response: m.attendance_response,
    has_logged_in: m.has_logged_in ?? false,
    has_paid_base_dues: m.has_paid_base_dues ?? false,
  }));

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <Link href="/admin/reports" className="btn btn-ghost btn-sm shrink-0">
          <ArrowLeft className="h-4 w-4" />
          Back
        </Link>
        <PageHeader title="Member Engagement" subtitle="Login, RSVP, and payment progression" />
      </div>

      <EngagementFunnel total={total} loggedIn={loggedIn} attending={attending} paidDues={paidDues} />

      <EngagementTabs members={normalizedMembers} />
    </div>
  );
}
