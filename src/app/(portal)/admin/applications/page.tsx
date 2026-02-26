import { checkCapacity, getApplications } from "./actions";
import { ApplicationFilters } from "./application-filters";
import { ApplicationTable } from "./application-table";

interface SearchParams {
  search?: string;
  virginBurner?: string;
  hasReferral?: string;
}

// Status configuration with colors and display order
const STATUS_CONFIG = [
  { value: "pending", label: "Pending Review", color: "warning" },
  { value: "invite_sent", label: "Interview Invite Sent", color: "info" },
  { value: "interview_scheduled", label: "Interview Scheduled", color: "primary" },
  { value: "approved", label: "Approved", color: "success" },
  { value: "waitlisted", label: "Waitlisted", color: "neutral" },
  { value: "rejected", label: "Rejected", color: "error" },
] as const;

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

      <div className="space-y-8">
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
                  applications={group.applications as Parameters<typeof ApplicationTable>[0]["applications"]}
                />
              </div>
            ) : (
              <div className="rounded-lg border border-base-300 bg-base-200/50 py-8 text-center text-base-content/60">
                No {group.label.toLowerCase()} applications
              </div>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}
