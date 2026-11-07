import Link from "next/link";
import { redirect } from "next/navigation";

import { requireAdminContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { Button, Card } from "@playaos/ui-kit";
import { ArrowLeft, CalendarX } from "lucide-react";

import { AdminScopeUnavailable } from "@/components/admin-scope-unavailable";
import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import { requireEventFeatureInScope } from "@/lib/event-features";
import { eventScopeToken, getRequestEventScope } from "@/lib/request-event-scope";

import { getUnsureDateMembers } from "./actions";
import { UnsureDatesList } from "./unsure-dates-list";

function UnsureDatesHeader({ backHref }: { backHref: string }) {
  return (
    <div className="flex items-center gap-3">
      <Button asChild variant="ghost" size="sm">
        <Link href={backHref} aria-label="Back to logistics">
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
  );
}

export default async function UnsureDatesPage() {
  const { orgId, profileId, role } = await requireAdminContext();
  const hasOperations = await hasAdminRole("operations");
  if (!hasOperations) redirect("/admin");

  // ADR-132: the selected event, the year's single event, or the annual path; never the clock.
  // Operations delegates (role "member" + adminRoles ["operations"]) passed the gate above.
  const scope = await getRequestEventScope(delegatedScopeActor({ orgId, profileId, role }, hasOperations), "manage");
  await requireEventFeatureInScope("ShelterManagement", orgId, scope.kind === "event" ? scope.event.id : null);

  if (scope.kind !== "event" && scope.kind !== "annual") {
    return (
      <div className="space-y-6">
        <UnsureDatesHeader backHref="/admin/logistics" />
        <AdminScopeUnavailable scope={scope} action="/admin/logistics/unsure-dates" feature="travel date tracking" />
      </div>
    );
  }

  const isEvent = scope.kind === "event";
  const backHref = isEvent ? `/admin/logistics?eventId=${encodeURIComponent(scope.event.id)}` : "/admin/logistics";
  const scopeLabel = isEvent ? scope.event.name : String(scope.year);
  const result = await getUnsureDateMembers(eventScopeToken(scope));

  return (
    <div className="space-y-6">
      <UnsureDatesHeader backHref={backHref} />

      {!result.success && (
        <div className="alert alert-error">
          <span>{result.error}</span>
        </div>
      )}

      {result.success && result.data.length === 0 && (
        <Card>
          <div className="flex flex-col items-center gap-3 py-12">
            <CalendarX className="h-12 w-12 text-base-content/30" />
            <p className="text-base-content/60">Everyone attending {scopeLabel} has confirmed their travel dates.</p>
          </div>
        </Card>
      )}

      {result.success && result.data.length > 0 && (
        <Card noPadding>
          <UnsureDatesList members={result.data} />
        </Card>
      )}
    </div>
  );
}
