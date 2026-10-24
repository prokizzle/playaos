import { MemberShiftSchedule } from "@playaos/ui-kit";
import { formatInTimeZone } from "date-fns-tz";

import { GateLockScreen } from "@/components/gates/gate-lock-screen";
import { checkShiftGate } from "@/lib/gates";
import { CAMP_TIME_ZONE } from "@/lib/meeting-time";
import { requirePlayaosMember } from "@/lib/playaos/request";

export default async function MemberShiftsPage() {
  const { domains } = await requirePlayaosMember();
  const data = await domains.shifts.getMemberSchedule();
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
