import Link from "next/link";

import { ArrowLeft, Hammer } from "lucide-react";
import type { Metadata } from "next";

import { PageHeader } from "@/components/page-header";
import { logError } from "@/lib/errors/logger";
import { redirectToPlayaosPortal } from "@/lib/playaos/dispositions";
import { getEventPhaseDates } from "@/lib/queries/event-phases";
import { createServiceClient } from "@/lib/supabase/server";
import { formatShortDate } from "@/lib/utils/date-format";

import { BuildWeekRosterTable } from "./roster-table";

export const metadata: Metadata = {
  title: "Build Week Headcount | Admin",
  description: "Members arriving during build week (SAP / early arrival)",
};

export default async function BuildWeekHeadcountPage() {
  redirectToPlayaosPortal("/admin/roster/build-week");
  const currentYear = new Date().getFullYear();
  const supabase = createServiceClient();
  const phases = await getEventPhaseDates(supabase, currentYear);

  if (!phases) {
    return (
      <div className="space-y-4">
        <Link href="/admin/headcounts" className="btn btn-ghost btn-sm gap-2">
          <ArrowLeft className="h-4 w-4" />
          Back to Headcounts
        </Link>
        <div className="py-12 text-center text-base-content/60">
          Event dates have not been configured for this year yet. Build week data will be available once burn week dates
          are set.
        </div>
      </div>
    );
  }

  // Members who are build week: is_build_week = true OR arrival before burn week starts.
  //
  // The attending filter is load-bearing. is_build_week is copied from
  // application.build_available at approval time and never revisited, so without
  // it the roster keeps counting people who have since answered not_attending —
  // and build crew gets sized against them.
  const { data: campYears, error: campYearsError } = await supabase
    .from("member_camp_years")
    .select("user_id, arrival_date, departure_date, is_build_week")
    .eq("year", currentYear)
    .eq("attendance_response", "attending")
    .or(`is_build_week.eq.true,arrival_date.lt.${phases.burnWeek.start}`);

  if (campYearsError) {
    logError(campYearsError, { action: "BuildWeekHeadcountPage.campYears" });
    return (
      <div className="space-y-4">
        <Link href="/admin/headcounts" className="btn btn-ghost btn-sm gap-2">
          <ArrowLeft className="h-4 w-4" />
          Back to Headcounts
        </Link>
        <div role="alert" className="alert alert-error">
          <span>Failed to load build week data. Please try again.</span>
        </div>
      </div>
    );
  }

  const campYearUserIds = campYears?.map((cy) => cy.user_id) ?? [];
  const campYearMap = new Map(campYears?.map((cy) => [cy.user_id, cy]) ?? []);

  const { data: profiles, error: profilesError } =
    campYearUserIds.length > 0
      ? await supabase
          .from("profiles")
          .select("id, name")
          .in("role", ["member", "admin"])
          .in("id", campYearUserIds)
          .order("name")
      : { data: [], error: null };

  if (profilesError) {
    logError(profilesError, { action: "BuildWeekHeadcountPage.profiles" });
    return (
      <div className="space-y-4">
        <Link href="/admin/headcounts" className="btn btn-ghost btn-sm gap-2">
          <ArrowLeft className="h-4 w-4" />
          Back to Headcounts
        </Link>
        <div role="alert" className="alert alert-error">
          <span>Failed to load member profiles. Please try again.</span>
        </div>
      </div>
    );
  }

  const members = (profiles ?? []).map((p) => {
    const cy = campYearMap.get(p.id);
    return {
      id: p.id,
      name: p.name,
      arrival_date: cy?.arrival_date ?? null,
      departure_date: cy?.departure_date ?? null,
      is_build_week: cy?.is_build_week ?? false,
    };
  });

  const missingArrivalDate = members.filter((m) => !m.arrival_date);

  return (
    <div className="space-y-6">
      <Link href="/admin/headcounts" className="btn btn-ghost btn-sm gap-2">
        <ArrowLeft className="h-4 w-4" />
        Back to Headcounts
      </Link>

      <PageHeader
        title="Build Week"
        subtitle={`Attending members arriving before ${formatShortDate(phases.burnWeek.start)} or flagged · ${members.length} ${members.length === 1 ? "member" : "members"}`}
      />

      <section className="card bg-base-100 shadow">
        <div className="card-body">
          <div className="flex items-center gap-2">
            <Hammer className="h-5 w-5" />
            <h2 className="card-title">Build Week Members ({members.length})</h2>
          </div>
          <p className="text-base-content/60 text-sm">
            Members attending this year with the <span className="badge badge-warning badge-sm">Build</span> flag set,
            or arriving before {formatShortDate(phases.burnWeek.start)}.
          </p>

          {missingArrivalDate.length > 0 && (
            <div role="alert" className="alert alert-warning alert-soft mt-2">
              <span>
                {missingArrivalDate.length} {missingArrivalDate.length === 1 ? "member has" : "members have"} no arrival
                date set — included based on build week flag only.{" "}
                <Link href="/admin/logistics/unsure-dates" className="link">
                  Chase travel dates
                </Link>
              </span>
            </div>
          )}

          <BuildWeekRosterTable members={members} />
        </div>
      </section>
    </div>
  );
}
