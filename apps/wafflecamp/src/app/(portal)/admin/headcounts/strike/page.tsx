import Link from "next/link";

import { ArrowLeft, Moon } from "lucide-react";
import type { Metadata } from "next";

import { PageHeader } from "@/components/page-header";
import { logError } from "@/lib/errors/logger";
import { redirectToPlayaosPortal } from "@/lib/playaos/dispositions";
import { getEventPhaseDates } from "@/lib/queries/event-phases";
import { createServiceClient } from "@/lib/supabase/server";
import { formatShortDate } from "@/lib/utils/date-format";

import { StrikeRosterTable } from "./roster-table";

export const metadata: Metadata = {
  title: "Strike Headcount | Admin",
  description: "Members staying for strike crew (post-event teardown)",
};

export default async function StrikeHeadcountPage() {
  redirectToPlayaosPortal("/admin/roster/strike-crew");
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
          Event dates have not been configured for this year yet. Strike crew data will be available once burn week
          dates are set.
        </div>
      </div>
    );
  }

  // Members who are strike crew: is_strike = true OR departure after burn week ends.
  //
  // The attending filter is load-bearing. is_strike is copied from
  // application.strike_available at approval time and never revisited, so without
  // it the roster keeps counting people who have since answered not_attending.
  const { data: campYears, error: campYearsError } = await supabase
    .from("member_camp_years")
    .select("user_id, arrival_date, departure_date, is_strike")
    .eq("year", currentYear)
    .eq("attendance_response", "attending")
    .or(`is_strike.eq.true,departure_date.gt.${phases.burnWeek.end}`);

  if (campYearsError) {
    logError(campYearsError, { action: "StrikeHeadcountPage.campYears" });
    return (
      <div className="space-y-4">
        <Link href="/admin/headcounts" className="btn btn-ghost btn-sm gap-2">
          <ArrowLeft className="h-4 w-4" />
          Back to Headcounts
        </Link>
        <div role="alert" className="alert alert-error">
          <span>Failed to load strike crew data. Please try again.</span>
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
    logError(profilesError, { action: "StrikeHeadcountPage.profiles" });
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
      is_strike: cy?.is_strike ?? false,
    };
  });

  const missingDepartureDate = members.filter((m) => !m.departure_date);

  return (
    <div className="space-y-6">
      <Link href="/admin/headcounts" className="btn btn-ghost btn-sm gap-2">
        <ArrowLeft className="h-4 w-4" />
        Back to Headcounts
      </Link>

      <PageHeader
        title="Strike Crew"
        subtitle={`Attending members departing after ${formatShortDate(phases.burnWeek.end)} or flagged · ${members.length} ${members.length === 1 ? "member" : "members"}`}
      />

      <section className="card bg-base-100 shadow">
        <div className="card-body">
          <div className="flex items-center gap-2">
            <Moon className="h-5 w-5" />
            <h2 className="card-title">Strike Members ({members.length})</h2>
          </div>
          <p className="text-base-content/60 text-sm">
            Members attending this year with the <span className="badge badge-info badge-sm">Strike</span> flag set, or
            departing after {formatShortDate(phases.burnWeek.end)}.
          </p>

          {missingDepartureDate.length > 0 && (
            <div role="alert" className="alert alert-info alert-soft mt-2">
              <span>
                {missingDepartureDate.length} {missingDepartureDate.length === 1 ? "member has" : "members have"} no
                departure date set — included based on strike flag only.{" "}
                <Link href="/admin/logistics/unsure-dates" className="link">
                  Chase travel dates
                </Link>
              </span>
            </div>
          )}

          <StrikeRosterTable members={members} />
        </div>
      </section>
    </div>
  );
}
