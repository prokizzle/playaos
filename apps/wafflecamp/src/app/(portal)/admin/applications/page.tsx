import { PageHeader } from "@/components/page-header";

import {
  addInterviewNote,
  approveApplication,
  checkCapacity,
  getApplications,
  rejectApplication,
  sendInterviewInvite,
} from "./actions";
import { ApplicationFilters } from "./application-filters";
import { ApplicationTable } from "./application-table";
import { STATUS_CONFIG } from "./page-config";

interface SearchParams {
  search?: string;
  virginBurner?: string;
  hasReferral?: string;
}

export default async function ApplicationsPage(props: { searchParams: Promise<SearchParams> }) {
  const searchParams = await props.searchParams;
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
    (
      app,
    ): app is typeof app & {
      profile: {
        id: string;
        name: string;
        email: string;
        phone: string | null;
        arrival_date: string | null;
        departure_date: string | null;
      };
    } => app.profile !== null && typeof app.profile === "object" && "id" in app.profile,
  );

  // Group applications by status
  const groupedApplications = STATUS_CONFIG.map((statusConfig) => ({
    ...statusConfig,
    applications: validApplications.filter((app) => app.status === statusConfig.value),
  }));

  const totalCount = validApplications.length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Applications"
        subtitle={`Review and manage camp applications (${totalCount} total)`}
        actions={
          capacity.limit > 0 ? (
            <div className={`badge badge-lg ${capacity.atCapacity ? "badge-error" : "badge-info"}`}>
              {capacity.atCapacity ? "At Capacity" : "Capacity"}: {capacity.current}/{capacity.limit}
            </div>
          ) : undefined
        }
      />

      <div className="flex items-center justify-between">
        <div className="flex flex-wrap gap-2">
          {STATUS_CONFIG.map((s) => {
            const count = groupedApplications.find((g) => g.value === s.value)?.applications.length ?? 0;
            return (
              <a key={s.value} href={`#${s.value}`} className={`badge badge-${s.color} badge-outline gap-1`}>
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

      <div className="space-y-6">
        {groupedApplications.map((group) => (
          <section key={group.value} id={group.value} className="scroll-mt-4">
            <div
              className={`mb-4 flex items-center gap-3 border-l-4 border-${group.color} bg-${group.color}/10 rounded-r-lg px-4 py-3`}
            >
              <div>
                <h2 className="font-semibold text-lg">{group.label}</h2>
                <p className="text-base-content/60 text-sm">
                  {group.applications.length} application{group.applications.length !== 1 ? "s" : ""}
                </p>
              </div>
            </div>

            {group.applications.length > 0 ? (
              <div className="overflow-hidden rounded-lg border border-base-300 bg-base-100 shadow-sm">
                <ApplicationTable
                  filters={{ status: group.value, search: search || undefined, virginBurner, hasReferral }}
                  applications={group.applications as Parameters<typeof ApplicationTable>[0]["applications"]}
                  actions={{ sendInterviewInvite, approveApplication, rejectApplication, addInterviewNote }}
                />
              </div>
            ) : (
              <div className="rounded-lg border border-base-300 bg-base-200/50 py-8 text-center text-base-content/60 text-sm">
                No {group.label.toLowerCase()} applications yet
              </div>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}
