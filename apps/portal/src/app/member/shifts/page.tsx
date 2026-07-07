import { redirect } from "next/navigation";

import { dbAdmin } from "@playa-os/db/client";
import { memberCampYears, profiles, shiftSignups, shifts, shiftTypes } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { checkShiftGate } from "@playa-os/portal-data/gates";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { Card } from "@playaos/ui-kit";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { Users } from "lucide-react";

import { GateLockScreen } from "@/components/gates/gate-lock-screen";

interface MemberShift {
  signup_id: string;
  shift_id: string;
  shift_type_name: string;
  shift_date: string;
  start_time: string;
  end_time: string;
  status: string;
  coworkers: string[];
}

async function fetchMemberPublishedShifts(userId: string, orgId: string): Promise<MemberShift[]> {
  const signupRows = await dbAdmin
    .select({
      signupId: shiftSignups.id,
      signupStatus: shiftSignups.status,
      shiftId: shifts.id,
      shiftDate: shifts.shiftDate,
      startTime: shifts.startTime,
      endTime: shifts.endTime,
      shiftTypeName: shiftTypes.name,
    })
    .from(shiftSignups)
    .innerJoin(shifts, and(eq(shifts.id, shiftSignups.shiftId), eq(shifts.orgId, orgId)))
    .leftJoin(shiftTypes, and(eq(shiftTypes.id, shifts.shiftTypeId), eq(shiftTypes.orgId, orgId)))
    .where(
      and(
        eq(shiftSignups.userId, userId),
        eq(shiftSignups.orgId, orgId),
        eq(shifts.isPublished, true),
        isNull(shiftSignups.canceledAt),
        isNull(shiftSignups.waitlistedAt),
      ),
    );

  const shiftIds = signupRows.map((r) => r.shiftId);
  const coworkerMap = new Map<string, string[]>();

  if (shiftIds.length > 0) {
    const coworkerRows = await dbAdmin
      .select({
        shiftId: shiftSignups.shiftId,
        userId: shiftSignups.userId,
        profileName: profiles.name,
      })
      .from(shiftSignups)
      .innerJoin(profiles, and(eq(profiles.id, shiftSignups.userId), eq(profiles.orgId, orgId)))
      .where(
        and(
          eq(shiftSignups.orgId, orgId),
          inArray(shiftSignups.shiftId, shiftIds),
          isNull(shiftSignups.canceledAt),
          isNull(shiftSignups.waitlistedAt),
        ),
      );

    for (const row of coworkerRows) {
      if (row.userId === userId) continue;
      const existing = coworkerMap.get(row.shiftId) || [];
      existing.push(row.profileName || "Unknown");
      coworkerMap.set(row.shiftId, existing);
    }
  }

  return signupRows.map((s) => ({
    signup_id: s.signupId,
    shift_id: s.shiftId,
    shift_type_name: s.shiftTypeName || "Unknown",
    shift_date: s.shiftDate || "",
    start_time: s.startTime || "",
    end_time: s.endTime || "",
    status: s.signupStatus ?? "signed_up",
    coworkers: coworkerMap.get(s.shiftId) || [],
  }));
}

export default async function MemberShiftsPage() {
  const { orgId, userId } = await requireOrgContext();

  const activeYear = await getActiveYear(orgId);
  const currentYear = activeYear?.year;

  const [profile, campYear] = await Promise.all([
    dbAdmin.query.profiles.findFirst({
      where: and(eq(profiles.id, userId), eq(profiles.orgId, orgId)),
      columns: { id: true, status: true },
    }),
    currentYear
      ? dbAdmin.query.memberCampYears.findFirst({
          where: and(
            eq(memberCampYears.userId, userId),
            eq(memberCampYears.year, currentYear),
            eq(memberCampYears.orgId, orgId),
          ),
          columns: { arrivalDate: true, departureDate: true },
        })
      : Promise.resolve(null),
  ]);

  if (!profile) redirect("/apply");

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

  const myShifts = await fetchMemberPublishedShifts(userId, orgId);

  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Los_Angeles" });
  const upcomingShifts = myShifts
    .filter((s) => s.shift_date >= today)
    .sort((a, b) => a.shift_date.localeCompare(b.shift_date));

  const pastShifts = myShifts
    .filter((s) => s.shift_date < today)
    .sort((a, b) => b.shift_date.localeCompare(a.shift_date));

  return (
    <div className="container space-y-6 py-6">
      <div>
        <h1 className="font-bold text-2xl">My Shifts</h1>
        <p className="text-base-content/60">View your assigned shifts and who you&apos;re working with</p>
      </div>

      <Card title="Upcoming Shifts">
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
                      {new Date(`${shift.shift_date}T00:00:00`).toLocaleDateString("en-US", {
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
      </Card>

      {pastShifts.length > 0 && (
        <Card title="Past Shifts">
          <div className="space-y-2">
            {pastShifts.slice(0, 10).map((shift) => (
              <div key={shift.signup_id} className="rounded bg-base-200/50 p-3">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="font-medium">{shift.shift_type_name}</p>
                    <p className="text-base-content/60 text-sm">
                      {new Date(`${shift.shift_date}T00:00:00`).toLocaleDateString()}
                    </p>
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
        </Card>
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
