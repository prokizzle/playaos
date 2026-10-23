import Link from "next/link";

import { ArrowLeft, CalendarX } from "lucide-react";

import { PageHeader } from "@/components/page-header";
import { redirectToPlayaosPortal } from "@/lib/playaos/dispositions";

import { getUnsureDateMembers, sendBulkDateNudges, sendDateNudge } from "./actions";
import { UnsureDatesList } from "./unsure-dates-list";

export default async function UnsureDatesPage() {
  redirectToPlayaosPortal("/admin/logistics/unsure-dates");
  const { members, error } = await getUnsureDateMembers();

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Link href="/admin/logistics" className="btn btn-ghost btn-sm">
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <PageHeader
          title="Unsure Travel Dates"
          subtitle="Members attending this year who haven't given an arrival or departure date"
        />
      </div>

      {error && (
        <div className="alert alert-error">
          <span>{error}</span>
        </div>
      )}

      {members && members.length === 0 && (
        <div className="flex flex-col items-center gap-3 py-12">
          <CalendarX className="h-12 w-12 text-base-content/30" />
          <p className="text-base-content/60">Everyone attending this year has given both travel dates.</p>
        </div>
      )}

      {members && members.length > 0 && (
        <UnsureDatesList members={members} actions={{ sendDateNudge, sendBulkDateNudges }} />
      )}
    </div>
  );
}
