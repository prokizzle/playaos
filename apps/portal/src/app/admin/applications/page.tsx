import { Suspense } from "react";

import { requireAdminContext } from "@playa-os/portal-auth/context";
import {
  type ApplicationScopeResolution,
  resolveApplicationScope,
} from "@playa-os/portal-data/applications/application-scope";
import { Card } from "@playaos/ui-kit";

import { PageSkeleton } from "@/components/skeletons";
import { requireEventFeatureInScope } from "@/lib/event-features";

import { checkCapacity, getApplicationListScope, getApplications } from "./actions";
import { ApplicationFilters } from "./application-filters";
import { ApplicationTable } from "./application-table";

interface SearchParams {
  search?: string;
  virginBurner?: string;
  hasReferral?: string;
}

// One notice per unresolved scope outcome; a new outcome fails the type check until it has one.
const SCOPE_NOTICES: Record<Exclude<ApplicationScopeResolution["status"], "resolved">, string> = {
  event_required: "This camp has several events this year. Applications are listed per event, so none are shown here.",
  event_not_found: "The selected event was not found, so there are no applications to show.",
  no_active_year: "No active camp year is configured, so there are no applications to show.",
};

// Status configuration with colors and display order
// Classes must be static strings for Tailwind's build-time scanner
const STATUS_CONFIG = [
  {
    value: "pending",
    label: "Pending Review",
    badgeClass: "badge-warning",
    sectionClass: "border-warning bg-warning/10",
  },
  {
    value: "invite_sent",
    label: "Vibe Check Invite Sent",
    badgeClass: "badge-info",
    sectionClass: "border-info bg-info/10",
  },
  {
    value: "interview_scheduled",
    label: "Vibe Check Scheduled",
    badgeClass: "badge-primary",
    sectionClass: "border-primary bg-primary/10",
  },
  {
    value: "interviewed",
    label: "Vibe Check Complete",
    badgeClass: "badge-secondary",
    sectionClass: "border-secondary bg-secondary/10",
  },
  { value: "approved", label: "Approved", badgeClass: "badge-success", sectionClass: "border-success bg-success/10" },
  {
    value: "waitlisted",
    label: "Waitlisted",
    badgeClass: "badge-neutral",
    sectionClass: "border-neutral bg-neutral/10",
  },
  { value: "rejected", label: "Rejected", badgeClass: "badge-error", sectionClass: "border-error bg-error/10" },
] as const;

async function ApplicationsContent({ searchParams }: { searchParams: SearchParams }) {
  const search = searchParams.search || "";
  const virginBurner =
    searchParams.virginBurner === "true" ? true : searchParams.virginBurner === "false" ? false : undefined;
  const hasReferral =
    searchParams.hasReferral === "true" ? true : searchParams.hasReferral === "false" ? false : undefined;

  const [scopeStatus, allApplications, capacity] = await Promise.all([
    getApplicationListScope(),
    getApplications({
      status: "all",
      search: search || undefined,
      virginBurner,
      hasReferral,
    }),
    checkCapacity(),
  ]);

  // Filter to only applications with valid profiles
  const validApplications = allApplications.filter(
    (app): app is typeof app & { profile: NonNullable<(typeof app)["profile"]> } =>
      app.profile !== null && typeof app.profile === "object" && "id" in app.profile,
  );

  // Group applications by status
  const groupedApplications = STATUS_CONFIG.map((statusConfig) => ({
    ...statusConfig,
    applications: validApplications.filter((app) => app.status === statusConfig.value),
  }));

  const totalCount = validApplications.length;

  return (
    <>
      <div className="flex items-start justify-between">
        <div>
          <h1 className="font-bold text-3xl">Applications</h1>
          <p className="text-base-content/60">Review and manage camp applications ({totalCount} total)</p>
        </div>
        {capacity.limit > 0 && (
          <div className={`badge badge-lg ${capacity.atCapacity ? "badge-error" : "badge-info"}`}>
            {capacity.atCapacity ? "At Capacity" : "Capacity"}: {capacity.current}/{capacity.limit}
          </div>
        )}
      </div>

      {scopeStatus !== "resolved" && (
        <div role="alert" className="alert alert-warning">
          {SCOPE_NOTICES[scopeStatus]}
        </div>
      )}

      <Card>
        <div className="flex items-center justify-between">
          <div className="flex flex-wrap gap-2">
            {STATUS_CONFIG.map((s) => {
              const count = groupedApplications.find((g) => g.value === s.value)?.applications.length ?? 0;
              return (
                <a key={s.value} href={`#${s.value}`} className={`badge ${s.badgeClass} badge-outline gap-1`}>
                  {s.label}: {count}
                </a>
              );
            })}
          </div>
          <ApplicationFilters
            initialSearch={search}
            initialVirginBurner={virginBurner}
            initialHasReferral={hasReferral}
            currentStatus="all"
          />
        </div>
      </Card>

      <div className="space-y-8">
        {groupedApplications.map((group) => (
          <section key={group.value} id={group.value} className="scroll-mt-4">
            <div className={`mb-4 flex items-center gap-3 ${group.sectionClass} rounded-lg border px-4 py-3`}>
              <div>
                <h2 className="font-semibold text-lg">{group.label}</h2>
                <p className="text-base-content/60 text-sm">
                  {group.applications.length} application{group.applications.length !== 1 ? "s" : ""}
                </p>
              </div>
            </div>

            {group.applications.length > 0 ? (
              <Card noPadding>
                <ApplicationTable
                  applications={group.applications as Parameters<typeof ApplicationTable>[0]["applications"]}
                />
              </Card>
            ) : (
              <div className="rounded-lg border border-base-300 bg-base-200/50 py-8 text-center text-base-content/60">
                No {group.label.toLowerCase()} applications
              </div>
            )}
          </section>
        ))}
      </div>
    </>
  );
}

export default async function ApplicationsPage(props: { searchParams: Promise<SearchParams> }) {
  // The guard checks the scope the list reads: the active year's event, or its annual path.
  const { orgId } = await requireAdminContext();
  const scope = await resolveApplicationScope(orgId);
  await requireEventFeatureInScope("ApplicationWorkflow", orgId, scope.status === "resolved" ? scope.eventId : null);
  const searchParams = await props.searchParams;

  return (
    <div className="space-y-6">
      <Suspense fallback={<PageSkeleton />}>
        <ApplicationsContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
