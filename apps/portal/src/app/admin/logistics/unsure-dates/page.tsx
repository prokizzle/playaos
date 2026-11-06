import Link from "next/link";

import { Button, Card } from "@playaos/ui-kit";
import { ArrowLeft, CalendarX } from "lucide-react";

import { requireEventFeature } from "@/lib/event-features";

import { getUnsureDateMembers } from "./actions";
import { UnsureDatesList } from "./unsure-dates-list";
export default async function UnsureDatesPage() {
  await requireEventFeature("ShelterManagement", "admin");
  const result = await getUnsureDateMembers();

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Button asChild variant="ghost" size="sm">
          <Link href="/admin/logistics" aria-label="Back to logistics">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </Link>
        </Button>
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
        <Card>
          <div className="flex flex-col items-center gap-3 py-12">
            <CalendarX className="h-12 w-12 text-base-content/30" />
            <p className="text-base-content/60">No active camp year — set one in Bookkeeping to track travel dates.</p>
          </div>
        </Card>
      )}

      {result.success && result.data.kind === "ok" && result.data.members.length === 0 && (
        <Card>
          <div className="flex flex-col items-center gap-3 py-12">
            <CalendarX className="h-12 w-12 text-base-content/30" />
            <p className="text-base-content/60">All active members have confirmed their travel dates.</p>
          </div>
        </Card>
      )}

      {result.success && result.data.kind === "ok" && result.data.members.length > 0 && (
        <Card noPadding>
          <UnsureDatesList members={result.data.members} />
        </Card>
      )}
    </div>
  );
}
