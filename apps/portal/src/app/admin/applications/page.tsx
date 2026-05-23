import { Suspense } from "react";

import { SectionCard } from "@playa-os/portal-ui/ui/section-card";

import { checkCapacity, getApplications } from "./actions";
import { ApplicationFilters } from "./application-filters";
import { ApplicationTable } from "./application-table";

interface SearchParams {
  search?: string;
  virginBurner?: string;
  hasReferral?: string;
}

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
    label: "Interview Invite Sent",
    badgeClass: "badge-info",
    sectionClass: "border-info bg-info/10",
  },
  {
    value: "interview_scheduled",
    label: "Interview Scheduled",
    badgeClass: "badge-primary",
    sectionClass: "border-primary bg-primary/10",
  },
  {
    value: "interviewed",
    label: "Interviewed",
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

  const [allApplications, capacity] = await Promise.all([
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

      <SectionCard>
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
      </SectionCard>

      <div className="space-y-8">
        {groupedApplications.map((group) => (
          <section key={group.value} id={group.value} className="scroll-mt-4">
            <div className={`mb-4 flex items-center gap-3 border-l-4 ${group.sectionClass} rounded-r-lg px-4 py-3`}>
              <div>
                <h2 className="font-semibold text-lg">{group.label}</h2>
                <p className="text-base-content/60 text-sm">
                  {group.applications.length} application{group.applications.length !== 1 ? "s" : ""}
                </p>
              </div>
            </div>

            {group.applications.length > 0 ? (
              <SectionCard noPadding>
                <ApplicationTable
                  applications={group.applications as Parameters<typeof ApplicationTable>[0]["applications"]}
                />
              </SectionCard>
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
  const searchParams = await props.searchParams;

  return (
    <div className="space-y-6">
      <Suspense
        fallback={
          <div className="animate-pulse space-y-6">
            <div className="flex items-start justify-between">
              <div className="space-y-2">
                <div className="h-9 w-48 rounded bg-base-200" />
                <div className="h-5 w-72 rounded bg-base-200" />
              </div>
              <div className="h-8 w-32 rounded-full bg-base-200" />
            </div>
            <div className="rounded-xl border border-base-300 bg-base-100 p-4">
              <div className="flex flex-wrap gap-2">
                {Array.from({ length: 7 }).map((_, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: skeleton placeholder, no stable identity
                  <div key={`badge-skeleton-${i}`} className="h-6 w-28 rounded-full bg-base-200" />
                ))}
              </div>
            </div>
            <div className="space-y-8">
              {Array.from({ length: 3 }).map((_, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: skeleton placeholder, no stable identity
                <div key={`group-skeleton-${i}`} className="space-y-4">
                  <div className="h-14 rounded-r-lg bg-base-200" />
                  <div className="space-y-2">
                    {Array.from({ length: 3 }).map((_, j) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: skeleton placeholder, no stable identity
                      <div key={`row-skeleton-${i}-${j}`} className="h-12 rounded bg-base-200" />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        }
      >
        <ApplicationsContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
