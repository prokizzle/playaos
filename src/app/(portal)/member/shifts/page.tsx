import { redirect } from "next/navigation";

import { Users } from "lucide-react";

import { GateLockScreen } from "@/components/gates/gate-lock-screen";
import { checkShiftGate } from "@/lib/gates";
import { createClient } from "@/lib/supabase/server";

export default async function MemberShiftsPage() {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  // Profile id = auth user id
  const currentYear = new Date().getFullYear();
  const [{ data: profile }, { data: campYear }] = await Promise.all([
    supabase.from("profiles").select("id, status").eq("id", user.id).single(),
    supabase
      .from("member_camp_years")
      .select("arrival_date, departure_date")
      .eq("user_id", user.id)
      .eq("year", currentYear)
      .maybeSingle(),
  ]);

  if (!profile) redirect("/apply");

  // Check Shift Gate - must have arrival and departure dates set
  const shiftGate = checkShiftGate({
    arrivalDate: campYear?.arrival_date ?? null,
    departureDate: campYear?.departure_date ?? null,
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

  // Get member's assigned shifts with coworkers (only published shifts)
  const { data: mySignups } = await supabase
    .from("shift_signups")
    .select(`
      id,
      status,
      shift:shifts!inner(
        id,
        shift_date,
        start_time,
        end_time,
        is_published,
        shift_type:shift_types(name),
        shift_signups(
          user_id,
          profile:profiles!shift_signups_user_id_fkey(name)
        )
      )
    `)
    .eq("user_id", user.id)
    .eq("shift.is_published", true);

  const myShifts =
    mySignups?.map((s) => ({
      signup_id: s.id,
      shift_id: s.shift?.id || "",
      shift_type_name: s.shift?.shift_type?.name || "Unknown",
      shift_date: s.shift?.shift_date || "",
      start_time: s.shift?.start_time || "",
      end_time: s.shift?.end_time || "",
      status: s.status ?? "signed_up",
      coworkers:
        s.shift?.shift_signups
          ?.filter((signup) => signup.user_id !== user.id)
          .map((signup) => signup.profile?.name || "Unknown") || [],
    })) || [];

  const upcomingShifts = myShifts
    .filter((s) => new Date(s.shift_date) >= new Date())
    .sort((a, b) => new Date(a.shift_date).getTime() - new Date(b.shift_date).getTime());

  const pastShifts = myShifts
    .filter((s) => new Date(s.shift_date) < new Date())
    .sort((a, b) => new Date(b.shift_date).getTime() - new Date(a.shift_date).getTime());

  return (
    <div className="container space-y-6 py-6">
      <div>
        <h1 className="font-bold text-2xl">My Shifts</h1>
        <p className="text-base-content/60">View your assigned shifts and who you&apos;re working with</p>
      </div>

      {/* Upcoming Shifts */}
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">Upcoming Shifts</h2>
          {upcomingShifts.length === 0 ? (
            <p className="text-base-content/60">No upcoming shifts assigned.</p>
          ) : (
            <div className="space-y-3">
              {upcomingShifts.map((shift) => (
                <div key={shift.signup_id} className="rounded border p-4">
                  <div className="flex items-start justify-between">
                    <div>
                      <p className="font-medium text-lg">{shift.shift_type_name}</p>
                      <p className="text-base-content/60">
                        {new Date(shift.shift_date).toLocaleDateString("en-US", {
                          weekday: "long",
                          month: "long",
                          day: "numeric",
                        })}
                      </p>
                      <p className="text-base-content/60 text-sm">
                        {shift.start_time?.slice(0, 5)} - {shift.end_time?.slice(0, 5)}
                      </p>
                    </div>
                    <span className="badge badge-primary">{shift.status}</span>
                  </div>

                  {/* Coworkers */}
                  {shift.coworkers.length > 0 && (
                    <div className="mt-3 border-t pt-3">
                      <div className="flex items-center gap-2 text-base-content/70 text-sm">
                        <Users className="h-4 w-4" />
                        <span>Working with:</span>
                        <span className="font-medium">{shift.coworkers.join(", ")}</span>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Past Shifts */}
      {pastShifts.length > 0 && (
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <h2 className="card-title">Past Shifts</h2>
            <div className="space-y-2">
              {pastShifts.slice(0, 10).map((shift) => (
                <div key={shift.signup_id} className="rounded bg-base-200/50 p-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="font-medium">{shift.shift_type_name}</p>
                      <p className="text-base-content/60 text-sm">{new Date(shift.shift_date).toLocaleDateString()}</p>
                    </div>
                    <span className={`badge ${shift.status === "completed" ? "badge-success" : "badge-secondary"}`}>
                      {shift.status}
                    </span>
                  </div>
                  {shift.coworkers.length > 0 && (
                    <p className="mt-1 text-base-content/60 text-sm">Worked with: {shift.coworkers.join(", ")}</p>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {myShifts.length === 0 && (
        <div className="rounded-lg border border-dashed p-8 text-center">
          <p className="text-base-content/60">You don&apos;t have any shifts assigned yet.</p>
          <p className="mt-1 text-base-content/60 text-sm">Shifts will be assigned by camp organizers.</p>
        </div>
      )}
    </div>
  );
}
