import { redirect } from "next/navigation";

import { and, eq, inArray } from "drizzle-orm";
import { Users } from "lucide-react";

import { GateLockScreen } from "@/components/gates/gate-lock-screen";
import { requireOrgContext } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { memberCampYears, profiles, shiftSignups, shifts, shiftTypes } from "@/lib/drizzle/schema/schema";
import { checkShiftGate } from "@/lib/gates";

export default async function MemberShiftsPage() {
  const { orgId, userId } = await requireOrgContext();

  const currentYear = new Date().getFullYear();

  // Fetch profile and camp year in parallel
  const [profile, campYear] = await Promise.all([
    db.query.profiles.findFirst({
      where: and(eq(profiles.id, userId), eq(profiles.orgId, orgId)),
      columns: { id: true, status: true },
    }),
    db.query.memberCampYears.findFirst({
      where: and(
        eq(memberCampYears.userId, userId),
        eq(memberCampYears.year, currentYear),
        eq(memberCampYears.orgId, orgId),
      ),
      columns: { arrivalDate: true, departureDate: true },
    }),
  ]);

  if (!profile) redirect("/apply");

  // Check Shift Gate - must have arrival and departure dates set
  const shiftGate = checkShiftGate({
    arrivalDate: campYear?.arrivalDate ?? null,
    departureDate: campYear?.departureDate ?? null,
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
  const mySignupRows = await db
    .select({
      signupId: shiftSignups.id,
      signupStatus: shiftSignups.status,
      shiftId: shifts.id,
      shiftDate: shifts.shiftDate,
      startTime: shifts.startTime,
      endTime: shifts.endTime,
      isPublished: shifts.isPublished,
      shiftTypeName: shiftTypes.name,
    })
    .from(shiftSignups)
    .innerJoin(shifts, eq(shifts.id, shiftSignups.shiftId))
    .innerJoin(shiftTypes, eq(shiftTypes.id, shifts.shiftTypeId))
    .where(and(eq(shiftSignups.userId, userId), eq(shiftSignups.orgId, orgId), eq(shifts.isPublished, true)));

  // For each shift, get coworkers
  const shiftIds = mySignupRows.map((r) => r.shiftId);
  const coworkerMap = new Map<string, string[]>();

  if (shiftIds.length > 0) {
    // Fetch all signups for these shifts to get coworker names
    const coworkerRows = await db
      .select({
        shiftId: shiftSignups.shiftId,
        userId: shiftSignups.userId,
        profileName: profiles.name,
      })
      .from(shiftSignups)
      .innerJoin(profiles, eq(profiles.id, shiftSignups.userId))
      .where(and(eq(shiftSignups.orgId, orgId), inArray(shiftSignups.shiftId, shiftIds)));

    for (const row of coworkerRows) {
      if (row.userId === userId) continue;
      const existing = coworkerMap.get(row.shiftId) || [];
      existing.push(row.profileName || "Unknown");
      coworkerMap.set(row.shiftId, existing);
    }
  }

  const myShifts = mySignupRows.map((s) => ({
    signup_id: s.signupId,
    shift_id: s.shiftId,
    shift_type_name: s.shiftTypeName || "Unknown",
    shift_date: s.shiftDate || "",
    start_time: s.startTime || "",
    end_time: s.endTime || "",
    status: s.signupStatus ?? "signed_up",
    coworkers: coworkerMap.get(s.shiftId) || [],
  }));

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
