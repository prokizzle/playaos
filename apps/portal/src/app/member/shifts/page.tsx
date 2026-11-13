import { notFound, redirect } from "next/navigation";

import { isEventFeatureEnabled } from "@playa-os/casl/features";
import { dbAdmin } from "@playa-os/db/client";
import { eventParticipations, organizations, profiles, shiftSignups, shifts, shiftTypes } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { isEligibleForShiftDate } from "@playa-os/portal-data/shifts/signup-guards";
import { Card } from "@playaos/ui-kit";
import { and, asc, count, eq, gte, inArray, isNull, or } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Users } from "lucide-react";

import { requireEventFeatureInScope } from "@/lib/event-features";
import { MEMBER_EVENT_OPTIONS } from "@/lib/request-event-context";
import { getRequestEventScope } from "@/lib/request-event-scope";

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

async function fetchMemberPublishedShifts(userId: string, orgId: string, eventId: string): Promise<MemberShift[]> {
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
    .innerJoin(
      shifts,
      and(
        eq(shifts.id, shiftSignups.shiftId),
        eq(shifts.orgId, orgId),
        eq(shifts.eventId, eventId),
        or(eq(shiftSignups.eventId, eventId), isNull(shiftSignups.eventId)),
      ),
    )
    .leftJoin(shiftTypes, and(eq(shiftTypes.id, shifts.shiftTypeId), eq(shiftTypes.orgId, orgId)))
    .leftJoin(
      signedUpByProfiles,
      and(eq(signedUpByProfiles.id, shiftSignups.signedUpByUserId), eq(signedUpByProfiles.orgId, orgId)),
    )
    .where(
      and(
        eq(shiftSignups.userId, userId),
        eq(shiftSignups.orgId, orgId),
        or(eq(shiftSignups.eventId, eventId), isNull(shiftSignups.eventId)),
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
          or(eq(shiftSignups.eventId, eventId), isNull(shiftSignups.eventId)),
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
  eventId: string,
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
      and(
        eq(shifts.orgId, orgId),
        eq(shifts.eventId, eventId),
        eq(shifts.isPublished, true),
        gte(shifts.shiftDate, today),
      ),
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
          or(eq(shiftSignups.eventId, eventId), isNull(shiftSignups.eventId)),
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
          or(eq(shiftSignups.eventId, eventId), isNull(shiftSignups.eventId)),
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
  const { orgId, profileId, role } = await requireOrgContext();
  // The layout's scope (playa-0i3qp.11.124): a year selection, or none, that resolves to the
  // year's single event shows that event's shifts. Shifts belong to an event, so an annual year or
  // one that asks for a choice shows the "Select an event" card.
  const scope = await getRequestEventScope({ orgId, profileId, role }, "read_member_event", MEMBER_EVENT_OPTIONS);
  if (scope.kind === "event_not_found") notFound();
  const selectedEvent = scope.kind === "event" ? scope.event : null;
  await requireEventFeatureInScope("ShiftScheduling", orgId, selectedEvent?.id ?? null);

  const [profile, participation, org] = await Promise.all([
    dbAdmin.query.profiles.findFirst({
      where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
      columns: { id: true, status: true },
    }),
    selectedEvent
      ? dbAdmin.query.eventParticipations.findFirst({
          where: and(
            eq(eventParticipations.profileId, profileId),
            eq(eventParticipations.orgId, orgId),
            eq(eventParticipations.eventId, selectedEvent.id),
          ),
          columns: { arrivalDate: true, departureDate: true, attendanceResponse: true, status: true },
        })
      : Promise.resolve(null),
    selectedEvent
      ? dbAdmin.query.organizations.findFirst({ where: eq(organizations.id, orgId) })
      : Promise.resolve(null),
  ]);
  if (!profile) redirect("/apply");
  if (
    selectedEvent &&
    org &&
    !isEventFeatureEnabled({
      orgFeatures: org.features as Record<string, unknown> | null,
      orgPreset: org.preset,
      eventPreset: selectedEvent.preset,
      eventOverrides: selectedEvent.featureOverrides,
      feature: "ShiftScheduling",
    })
  )
    notFound();
  const requiresCampAttendanceWindow =
    !!selectedEvent &&
    !!org &&
    isEventFeatureEnabled({
      orgFeatures: org.features as Record<string, unknown> | null,
      orgPreset: org.preset,
      eventPreset: selectedEvent.preset,
      eventOverrides: selectedEvent.featureOverrides,
      feature: "ShelterManagement",
    });
  const needsAttendanceWindow =
    requiresCampAttendanceWindow && (!participation?.arrivalDate || !participation.departureDate);

  const myShifts =
    selectedEvent && participation?.status === "confirmed" && participation.attendanceResponse !== "not_attending"
      ? await fetchMemberPublishedShifts(profileId, orgId, selectedEvent.id)
      : [];

  const today = new Date().toLocaleDateString("sv-SE", { timeZone: selectedEvent?.timezone ?? "UTC" });
  const upcomingShifts = myShifts
    .filter((s) => s.shift_date >= today)
    .sort((a, b) => a.shift_date.localeCompare(b.shift_date));

  const pastShifts = myShifts
    .filter((s) => s.shift_date < today)
    .sort((a, b) => b.shift_date.localeCompare(a.shift_date));

  const availableShifts =
    profile.status === "active" &&
    selectedEvent &&
    participation?.status === "confirmed" &&
    participation.attendanceResponse !== "not_attending" &&
    !needsAttendanceWindow
      ? await fetchAvailableShifts(
          profileId,
          orgId,
          participation?.arrivalDate ?? null,
          participation?.departureDate ?? null,
          today,
          selectedEvent.id,
        )
      : [];

  return (
    <div className="container space-y-6 py-6">
      <div>
        <h1 className="font-bold text-2xl">Shifts</h1>
        <p className="text-base-content/60">Browse open shifts, sign up, and see who you&apos;re working with</p>
      </div>

      {!selectedEvent ? (
        <Card title="Select an event">
          <p className="text-base-content/60">Choose one of your events above to see its shifts and commitments.</p>
        </Card>
      ) : profile.status === "active" &&
        participation?.status === "confirmed" &&
        participation.attendanceResponse !== "not_attending" &&
        !needsAttendanceWindow ? (
        <AvailableShifts
          eventId={selectedEvent.id}
          shifts={availableShifts}
          actions={{ signUp: signUpForShift, cancel: cancelShiftSignup }}
        />
      ) : participation?.attendanceResponse === "not_attending" ? (
        <Card title="Not attending this event">
          <p className="text-base-content/60">
            Your shift signups are hidden because you marked that you are not attending.
          </p>
        </Card>
      ) : needsAttendanceWindow ? (
        <Card title="Add your arrival and departure dates">
          <p className="text-base-content/60">
            Set the dates you will be at this camp before signing up for shifts. Update them in your{" "}
            <a href="/member/profile" className="link link-primary">
              profile
            </a>
            .
          </p>
        </Card>
      ) : (
        <Card title="Shifts unavailable">
          <p className="text-base-content/60">An active member participation is required to sign up for shifts.</p>
        </Card>
      )}

      {selectedEvent && (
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
      )}

      {selectedEvent && pastShifts.length > 0 && (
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
