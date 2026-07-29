import { redirect } from "next/navigation";

import { dbAdmin } from "@playa-os/db/client";
import { memberCampYears, profiles, shiftSignups, shifts, shiftTypes } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { checkShiftGate } from "@playa-os/portal-data/gates";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { isEligibleForShiftDate, SHIFT_TIMEZONE } from "@playa-os/portal-data/shifts/signup-guards";
import { Card } from "@playaos/ui-kit";
import { and, asc, count, eq, gte, inArray, isNull } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Users } from "lucide-react";

import { GateLockScreen } from "@/components/gates/gate-lock-screen";

import { cancelShiftSignup, signUpForShift } from "./actions";
import { type AvailableShift, AvailableShifts } from "./available-shifts";

// Separate alias: `profiles` is already joined for coworker names, so the actor join
// needs its own reference.
const signedUpByProfiles = alias(profiles, "signed_up_by_profiles");

interface MemberShift {
  signup_id: string;
  shift_id: string;
  shift_type_name: string;
  shift_date: string;
  start_time: string;
  end_time: string;
  status: string;
  coworkers: string[];
  /** Set only when someone ELSE signed this member up — their group leader (PLA-972). */
  signed_up_by_name: string | null;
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
      // Who signed this member up. Equals their own id for self-signup; differs when a
      // group leader acted for them (PLA-972). Without reading this the column stays
      // write-only and the member never learns a shift was booked on their behalf.
      signedUpByUserId: shiftSignups.signedUpByUserId,
      signedUpByName: signedUpByProfiles.name,
      signedUpByFirstName: signedUpByProfiles.firstName,
      signedUpByLastName: signedUpByProfiles.lastName,
    })
    .from(shiftSignups)
    .innerJoin(shifts, and(eq(shifts.id, shiftSignups.shiftId), eq(shifts.orgId, orgId)))
    .leftJoin(shiftTypes, and(eq(shiftTypes.id, shifts.shiftTypeId), eq(shiftTypes.orgId, orgId)))
    .leftJoin(
      signedUpByProfiles,
      and(eq(signedUpByProfiles.id, shiftSignups.signedUpByUserId), eq(signedUpByProfiles.orgId, orgId)),
    )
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
    // Only surface an attributor when it was someone else — showing "signed up by you"
    // on every self-signup would be noise.
    signed_up_by_name:
      s.signedUpByUserId && s.signedUpByUserId !== userId
        ? // `""` is not nullish, so `??` would not fall through to the name parts.
          s.signedUpByName?.trim() ||
          `${s.signedUpByFirstName ?? ""} ${s.signedUpByLastName ?? ""}`.trim() ||
          "your group leader"
        : null,
  }));
}

// Published, not-yet-past shifts the member can browse and sign up for, annotated with fill counts,
// eligibility (within the member's attendance window), and whether the member is already on it.
async function fetchAvailableShifts(
  userId: string,
  orgId: string,
  arrivalDate: string | null,
  departureDate: string | null,
  today: string,
  year: number,
): Promise<AvailableShift[]> {
  const rows = await dbAdmin
    .select({
      id: shifts.id,
      shiftDate: shifts.shiftDate,
      startTime: shifts.startTime,
      endTime: shifts.endTime,
      maxSlots: shifts.maxSlots,
      shiftTypeName: shiftTypes.name,
    })
    .from(shifts)
    .leftJoin(shiftTypes, and(eq(shiftTypes.id, shifts.shiftTypeId), eq(shiftTypes.orgId, orgId)))
    .where(
      and(eq(shifts.orgId, orgId), eq(shifts.year, year), eq(shifts.isPublished, true), gte(shifts.shiftDate, today)),
    )
    .orderBy(asc(shifts.shiftDate), asc(shifts.startTime));

  const shiftIds = rows.map((r) => r.id);
  if (shiftIds.length === 0) return [];

  const [counts, mine] = await Promise.all([
    dbAdmin
      .select({ shiftId: shiftSignups.shiftId, cnt: count() })
      .from(shiftSignups)
      .where(
        and(
          inArray(shiftSignups.shiftId, shiftIds),
          eq(shiftSignups.orgId, orgId),
          isNull(shiftSignups.canceledAt),
          isNull(shiftSignups.waitlistedAt),
        ),
      )
      .groupBy(shiftSignups.shiftId),
    dbAdmin
      .select({ id: shiftSignups.id, shiftId: shiftSignups.shiftId })
      .from(shiftSignups)
      .where(
        and(
          eq(shiftSignups.userId, userId),
          eq(shiftSignups.orgId, orgId),
          inArray(shiftSignups.shiftId, shiftIds),
          isNull(shiftSignups.canceledAt),
          isNull(shiftSignups.waitlistedAt),
        ),
      ),
  ]);

  const countMap = new Map(counts.map((c) => [c.shiftId, Number(c.cnt)]));
  const mineMap = new Map(mine.map((m) => [m.shiftId, m.id]));

  return rows.map((r) => {
    const currentSignups = countMap.get(r.id) ?? 0;
    const maxSlots = r.maxSlots; // number | null; null = unlimited capacity
    const signupId = mineMap.get(r.id) ?? null;
    return {
      id: r.id,
      shiftTypeName: r.shiftTypeName ?? "Unknown",
      shiftDate: r.shiftDate ?? "",
      startTime: r.startTime ?? "",
      endTime: r.endTime ?? "",
      currentSignups,
      maxSlots,
      isFull: maxSlots != null && currentSignups >= maxSlots,
      isEligible: isEligibleForShiftDate(r.shiftDate ?? "", arrivalDate, departureDate),
      isSignedUp: signupId !== null,
      signupId,
    };
  });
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

  const today = new Date().toLocaleDateString("sv-SE", { timeZone: SHIFT_TIMEZONE });
  const upcomingShifts = myShifts
    .filter((s) => s.shift_date >= today)
    .sort((a, b) => a.shift_date.localeCompare(b.shift_date));

  const pastShifts = myShifts
    .filter((s) => s.shift_date < today)
    .sort((a, b) => b.shift_date.localeCompare(a.shift_date));

  const availableShifts =
    profile.status === "active" && currentYear !== undefined
      ? await fetchAvailableShifts(
          userId,
          orgId,
          campYear?.arrivalDate ?? null,
          campYear?.departureDate ?? null,
          today,
          currentYear,
        )
      : [];

  return (
    <div className="container space-y-6 py-6">
      <div>
        <h1 className="font-bold text-2xl">Shifts</h1>
        <p className="text-base-content/60">Browse open shifts, sign up, and see who you&apos;re working with</p>
      </div>

      {profile.status === "active" && (
        <AvailableShifts shifts={availableShifts} actions={{ signUp: signUpForShift, cancel: cancelShiftSignup }} />
      )}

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

                {shift.signed_up_by_name && (
                  <p className="mt-2 text-base-content/60 text-sm">
                    Signed up for you by <span className="font-medium">{shift.signed_up_by_name}</span>
                  </p>
                )}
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
          <p className="text-base-content/60">You haven&apos;t signed up for any shifts yet.</p>
          <p className="mt-1 text-base-content/60 text-sm">
            Sign up for an available shift above, or your camp organizers may assign you one.
          </p>
        </div>
      )}
    </div>
  );
}
