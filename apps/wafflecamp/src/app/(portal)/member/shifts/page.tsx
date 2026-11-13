import { MemberShiftSchedule } from "@playaos/ui-kit";
import { formatInTimeZone } from "date-fns-tz";

import { GateLockScreen } from "@/components/gates/gate-lock-screen";
import { ScopeReloadNotice, ShellScopeMatch } from "@/components/member/shell-scope";
import { checkShiftGate } from "@/lib/gates";
import { CAMP_TIME_ZONE } from "@/lib/meeting-time";
import { ambiguousShiftYearMessage, isAmbiguousShiftYear } from "@/lib/playaos/domains/shift-event-scope";
import type { ShiftsDomain as PlayaosShifts } from "@/lib/playaos/domains/shifts";
import { loadInSelectedScope } from "@/lib/playaos/member-page-scope";
import { requirePlayaosMember } from "@/lib/playaos/request";

/** The page shell when no single schedule can be read: no configured year, or several events. */
function ShiftsUnavailable({ message }: { message: string }) {
  return (
    <div role="alert" className="alert alert-warning container py-6">
      <span>{message}</span>
    </div>
  );
}

type ScheduleRead =
  | { kind: "schedule"; data: Awaited<ReturnType<PlayaosShifts["getMemberSchedule"]>> }
  | { kind: "unavailable"; message: string };

const NO_CONFIGURED_YEAR = "No active camp year is configured yet, so there is no shift schedule to show.";

export default async function MemberShiftsPage() {
  const { domains } = await requirePlayaosMember();
  // The shell's selected event (playa-0i3qp.11.140). Without a selection, the camp's configured year,
  // never the clock (ADR-132), exactly as on main: without one the API answers 400, so show the same
  // unconfigured state as the admin shifts page instead.
  const loaded = await loadInSelectedScope(domains, async (scope): Promise<ScheduleRead> => {
    if (scope) return { kind: "schedule", data: await domains.shifts.getMemberSchedule(scope) };
    const year = await domains.importantDates.getConfiguredActiveYear();
    if (year === null) return { kind: "unavailable", message: NO_CONFIGURED_YEAR };
    try {
      return { kind: "schedule", data: await domains.shifts.getMemberSchedule() };
    } catch (error) {
      // The configured camp year has several events and none is selected (409 EVENT_REQUIRED): the
      // notice as on main, with no event-list read. A selected event never answers this 409.
      if (!isAmbiguousShiftYear(error)) throw error;
      return { kind: "unavailable", message: ambiguousShiftYearMessage(year) };
    }
  });
  if (loaded.kind === "pick") return <ScopeReloadNotice />;
  // Every view, the unavailable notice and the travel-date gate included, renders inside the
  // shell-scope check (#2522 review, r4563613315).
  return <ShellScopeMatch scope={loaded.scope}>{shiftsView(loaded.value)}</ShellScopeMatch>;
}

function shiftsView(read: ScheduleRead) {
  if (read.kind === "unavailable") return <ShiftsUnavailable message={read.message} />;
  const { data } = read;
  // Check Shift Gate - must have arrival and departure dates set
  const shiftGate = checkShiftGate({
    arrivalDate: data.arrivalDate ?? null,
    departureDate: data.departureDate ?? null,
  });

  if (shiftGate.status === "locked") {
    return (
      <GateLockScreen
        gate={shiftGate}
        title="Set Your Travel Dates"
        description="We need to know when you'll be at camp to show you your assigned shifts."
      />
    );
  }

  return (
    <MemberShiftSchedule
      data={data}
      today={formatInTimeZone(new Date(), CAMP_TIME_ZONE, "yyyy-MM-dd")}
      className="container py-6"
    />
  );
}
