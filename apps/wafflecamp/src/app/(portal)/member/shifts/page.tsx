import { MemberShiftSchedule } from "@playaos/ui-kit";
import { formatInTimeZone } from "date-fns-tz";

import { GateLockScreen } from "@/components/gates/gate-lock-screen";
import { checkShiftGate } from "@/lib/gates";
import { CAMP_TIME_ZONE } from "@/lib/meeting-time";
import { ambiguousShiftYearMessage, isAmbiguousShiftYear } from "@/lib/playaos/domains/shift-event-scope";
import { requirePlayaosMember } from "@/lib/playaos/request";

/** The page shell when no single schedule can be read: no configured year, or several events. */
function ShiftsUnavailable({ message }: { message: string }) {
  return (
    <div role="alert" className="alert alert-warning container py-6">
      <span>{message}</span>
    </div>
  );
}

export default async function MemberShiftsPage() {
  const { domains } = await requirePlayaosMember();
  // The schedule is read for the camp's configured year, never the clock (ADR-132). Without one the
  // API answers 400, so show the same unconfigured state as the admin shifts page instead.
  const year = await domains.importantDates.getConfiguredActiveYear();
  if (year === null) {
    return (
      <ShiftsUnavailable message="No active camp year is configured yet, so there is no shift schedule to show." />
    );
  }
  let data: Awaited<ReturnType<typeof domains.shifts.getMemberSchedule>>;
  try {
    data = await domains.shifts.getMemberSchedule();
  } catch (error) {
    // The configured camp year has several events, so no single schedule can be read (409 EVENT_REQUIRED).
    if (!isAmbiguousShiftYear(error)) throw error;
    return <ShiftsUnavailable message={ambiguousShiftYearMessage(year)} />;
  }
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
