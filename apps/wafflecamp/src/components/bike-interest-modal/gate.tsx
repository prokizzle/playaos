import type { BikeInterestFormActions } from "@/app/(portal)/member/bike-interest/bike-interest-form";
import { logError } from "@/lib/errors/logger";
import { globalBackend } from "@/lib/playaos/flag";
import { createClient } from "@/lib/supabase/server";

import { BikeInterestModalClient } from "./gate-client";

interface BikeInterestModalGateProps {
  actions: BikeInterestFormActions;
}

export async function BikeInterestModalGate({ actions }: BikeInterestModalGateProps) {
  // A legacy surface: it reads the clock-year row, and its submit carries no scope, so under PlayaOS
  // it would save to the configured year rather than the shell's selected event (#2509 review round 3).
  // The member bike page asks under the selected event there.
  if (globalBackend() !== "legacy") return null;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const year = new Date().getFullYear();

  try {
    const { data, error } = await supabase
      .from("member_camp_years")
      .select("wants_bike_rental, bike_type_preference, attendance_response")
      .eq("user_id", user.id)
      .eq("year", year)
      .maybeSingle();

    if (error) {
      logError(new Error(error.message), {
        action: "BikeInterestModalGate.lookup",
        extra: { code: (error as { code?: string }).code },
      });
      return null;
    }
    if (!data) return null;
    if (data.wants_bike_rental !== null && data.wants_bike_rental !== undefined) return null;
    // Defense in depth: even though the parent layout suppresses the modal
    // until the attendance gate is cleared, the gate component itself also
    // refuses to render when attendance hasn't been answered yet.
    if (data.attendance_response == null) return null;
    if (data.attendance_response === "not_attending") return null;

    return <BikeInterestModalClient initial={data} actions={actions} />;
  } catch (err) {
    logError(err, { action: "BikeInterestModalGate.unexpected" });
    return null;
  }
}
