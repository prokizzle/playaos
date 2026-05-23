import Link from "next/link";

import { SectionCard } from "@playa-os/portal-ui/ui/section-card";
import { ArrowLeft, CalendarX } from "lucide-react";

import { getUnsureDateMembers } from "./actions";
import { UnsureDatesList } from "./unsure-dates-list";

export default async function UnsureDatesPage() {
  const result = await getUnsureDateMembers();

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Link href="/admin/logistics" className="btn btn-ghost btn-sm" aria-label="Back to logistics">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        </Link>
        <div>
          <h1 className="font-bold text-2xl">Unsure Travel Dates</h1>
          <p className="text-base-content/60 text-sm">
            Members who haven&apos;t confirmed their arrival or departure dates
          </p>
        </div>
      </div>

      {!result.success && (
        <div className="alert alert-error">
          <span>{result.error}</span>
        </div>
      )}

      {result.success && result.data.kind === "no-active-year" && (
        <SectionCard>
          <div className="flex flex-col items-center gap-3 py-12">
            <CalendarX className="h-12 w-12 text-base-content/30" />
            <p className="text-base-content/60">No active camp year — set one in Bookkeeping to track travel dates.</p>
          </div>
        </SectionCard>
      )}

      {result.success && result.data.kind === "ok" && result.data.members.length === 0 && (
        <SectionCard>
          <div className="flex flex-col items-center gap-3 py-12">
            <CalendarX className="h-12 w-12 text-base-content/30" />
            <p className="text-base-content/60">All active members have confirmed their travel dates.</p>
          </div>
        </SectionCard>
      )}

      {result.success && result.data.kind === "ok" && result.data.members.length > 0 && (
        <SectionCard noPadding>
          <UnsureDatesList members={result.data.members} />
        </SectionCard>
      )}
    </div>
  );
}
