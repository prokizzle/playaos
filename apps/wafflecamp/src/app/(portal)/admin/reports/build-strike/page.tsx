import { redirect } from "next/navigation";

import { Hammer, type LucideIcon, Sparkles, Users } from "lucide-react";
import type { Metadata } from "next";

import { PageHeader } from "@/components/page-header";
import { getPlayaos } from "@/lib/playaos";
import { getMemberToken } from "@/lib/playaos/token";

export const metadata: Metadata = {
  title: "Build & Strike Availability | Reports",
  description: "Members who indicated availability for build week or strike",
};

interface AvailabilityRow {
  user_id: string;
  name: string;
  email: string;
  is_build_week: boolean | null;
  is_strike: boolean | null;
  build_arrival_date: string | null;
  departure_date: string | null;
  app_build_arrival: string | null;
  app_build_skills: string | null;
  app_strike_departure: string | null;
  app_strike_help: string | null;
}

// SSR runs on whatever server timezone Vercel allocates. Pin to UTC so the
// rendered dates are deterministic across environments.
function formatDate(value: string | null): string {
  if (!value) return "—";
  return new Date(`${value}T00:00:00Z`).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

function NotesCell({ value }: { value: string | null }) {
  if (!value || value.trim() === "") return <span className="text-base-content/40">—</span>;
  return <span className="whitespace-pre-wrap text-sm">{value}</span>;
}

function AvailabilitySection({
  title,
  icon: Icon,
  rows,
  dateLabel,
  dateField,
  appDateField,
  appNotesField,
  notesLabel,
}: {
  title: string;
  icon: LucideIcon;
  rows: AvailabilityRow[];
  dateLabel: string;
  dateField: "build_arrival_date" | "departure_date";
  appDateField: "app_build_arrival" | "app_strike_departure";
  appNotesField: "app_build_skills" | "app_strike_help";
  notesLabel: string;
}) {
  return (
    <div className="card bg-base-100 shadow">
      <div className="card-body border-base-300 border-b">
        <h2 className="card-title flex items-center gap-2">
          <Icon className="h-5 w-5" />
          {title}
          <span className="badge badge-neutral">{rows.length}</span>
        </h2>
      </div>
      {rows.length === 0 ? (
        <div className="card-body items-center py-12 text-center">
          <Users className="h-10 w-10 text-base-content/40" />
          <p className="text-base-content/60 text-sm">No members indicated availability yet.</p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="table-sm table">
            <thead>
              <tr>
                <th>Member</th>
                <th className="whitespace-nowrap">{dateLabel}</th>
                <th className="whitespace-nowrap">App-form date</th>
                <th>{notesLabel}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.user_id}>
                  <td>
                    <div>
                      <p className="font-medium">{row.name}</p>
                      <p className="text-base-content/50 text-xs">{row.email}</p>
                    </div>
                  </td>
                  <td className="whitespace-nowrap text-sm">{formatDate(row[dateField])}</td>
                  <td className="text-sm">
                    <NotesCell value={row[appDateField]} />
                  </td>
                  <td>
                    <NotesCell value={row[appNotesField]} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default async function BuildStrikeReportPage() {
  // Admin access is enforced by the (portal)/admin layout — no extra gate here.
  const currentYear = new Date().getFullYear();

  const memberToken = await getMemberToken();
  if (!memberToken) {
    redirect("/login");
  }

  // Source of truth is member_camp_years.is_build_week / is_strike for the
  // current camp year, read through the facade (PLA-1189).
  let rows: AvailabilityRow[];
  try {
    rows = await getPlayaos(memberToken).reports.getBuildStrike({ year: currentYear });
  } catch {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Build & Strike Availability"
          subtitle="Members who indicated they can help with build week or strike"
        />
        <div className="alert alert-error">Unable to load build/strike data right now. Please try again later.</div>
      </div>
    );
  }

  const buildRows = rows.filter((r) => r.is_build_week === true).sort((a, b) => a.name.localeCompare(b.name));
  const strikeRows = rows.filter((r) => r.is_strike === true).sort((a, b) => a.name.localeCompare(b.name));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Build & Strike Availability"
        subtitle="Members who indicated they can help with build week or strike"
      />

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="card bg-base-100 shadow">
          <div className="card-body py-4">
            <div className="flex items-center gap-3">
              <Hammer className="h-5 w-5 text-warning" />
              <div>
                <p className="font-bold text-2xl">{buildRows.length}</p>
                <p className="text-base-content/60 text-xs">Build Week volunteers</p>
              </div>
            </div>
          </div>
        </div>
        <div className="card bg-base-100 shadow">
          <div className="card-body py-4">
            <div className="flex items-center gap-3">
              <Sparkles className="h-5 w-5 text-accent" />
              <div>
                <p className="font-bold text-2xl">{strikeRows.length}</p>
                <p className="text-base-content/60 text-xs">Strike volunteers</p>
              </div>
            </div>
          </div>
        </div>
      </div>

      <AvailabilitySection
        title="Build Week"
        icon={Hammer}
        rows={buildRows}
        dateLabel="Build arrival"
        dateField="build_arrival_date"
        appDateField="app_build_arrival"
        appNotesField="app_build_skills"
        notesLabel="Skills (from application)"
      />

      <AvailabilitySection
        title="Strike"
        icon={Sparkles}
        rows={strikeRows}
        dateLabel="Departure"
        dateField="departure_date"
        appDateField="app_strike_departure"
        appNotesField="app_strike_help"
        notesLabel="How they can help (from application)"
      />
    </div>
  );
}
