import Link from "next/link";

import { ArrowLeft, CalendarX } from "lucide-react";

import { SectionCard } from "@/components/ui/section-card";

import { getUnsureDateMembers } from "./actions";
import { UnsureDatesList } from "./unsure-dates-list";

export default async function UnsureDatesPage() {
  const { members } = await getUnsureDateMembers();
  const error: string | undefined = undefined;

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Link href="/admin/logistics" className="btn btn-ghost btn-sm">
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div>
          <h1 className="font-bold text-2xl">Unsure Travel Dates</h1>
          <p className="text-base-content/60 text-sm">
            Members who haven&apos;t confirmed their arrival or departure dates
          </p>
        </div>
      </div>

      {error && (
        <div className="alert alert-error">
          <span>{error}</span>
        </div>
      )}

      {members && members.length === 0 && (
        <SectionCard>
          <div className="flex flex-col items-center gap-3 py-12">
            <CalendarX className="h-12 w-12 text-base-content/30" />
            <p className="text-base-content/60">All active members have confirmed their travel dates.</p>
          </div>
        </SectionCard>
      )}

      {members && members.length > 0 && (
        <SectionCard noPadding>
          <UnsureDatesList members={members} />
        </SectionCard>
      )}
    </div>
  );
}
