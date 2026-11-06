import type { AdminShift, EventScopeParams, PlayaOSClient, ShiftPlannerData } from "@playaos/api-client";

import { getMemberShiftQuotaStatus, validateShiftAssignment } from "@/app/(portal)/admin/shifts/utils";

import { yearOfDate, yearScope } from "./shift-event-scope";

/** The scope the planner resolved, so the shift list reads the same event (or annual year) as the roster. */
const resolvedScope = (data: ShiftPlannerData): EventScopeParams =>
  data.eventId ? { eventId: data.eventId, year: data.year } : { year: data.year };

async function snapshot(client: PlayaOSClient, scope: EventScopeParams) {
  const data = await client.shifts.planner(scope);
  const shifts: AdminShift[] = [];
  let cursor: string | undefined;
  do {
    const page = await client.shifts.adminList({ ...resolvedScope(data), limit: 100, cursor });
    shifts.push(...page.data);
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return { ...data, shifts };
}
const memberRow = (member: ShiftPlannerData["members"][number]) => ({
  id: member.id,
  name: member.name,
  email: member.email ?? "",
  dietary_restrictions: member.dietaryRestrictions,
  shift_capabilities: member.shiftCapabilities,
  arrival_date: member.arrivalDate,
  departure_date: member.departureDate,
});

/** The date's year, or no scope so the API resolves its configured camp year; the API picks the event (ADR-132). */
function plannerForDate(client: PlayaOSClient, date: string) {
  return client.shifts.planner(yearScope(yearOfDate(date)));
}

export function buildShiftPlannerReads(getClient: () => PlayaOSClient) {
  return {
    async getAvailableMembersForShift(date: string) {
      const data = await plannerForDate(getClient(), date);
      return { members: data.members.map(memberRow).filter((member) => validateShiftAssignment(date, member).valid) };
    },
    async getAvailableSheltersForShift(date: string) {
      const data = await plannerForDate(getClient(), date);
      return {
        shelters: data.shelters
          .map((shelter) => {
            const members = data.members
              .filter((member) => member.shelters.some((value) => value.id === shelter.id))
              .map((member) => {
                const valid = validateShiftAssignment(date, memberRow(member));
                return {
                  id: member.id,
                  name: member.name,
                  available: valid.valid,
                  reason: valid.valid ? undefined : valid.error,
                };
              });
            return {
              id: shelter.id,
              name: shelter.name,
              shelter_type: shelter.shelterType,
              members,
              allAvailable: members.every((member) => member.available),
              availableCount: members.filter((member) => member.available).length,
            };
          })
          .filter((shelter) => shelter.members.length > 0),
      };
    },
    async getUnassignedMembers(year?: number) {
      const data = await snapshot(getClient(), yearScope(year));
      const assigned = new Set(
        data.shifts.flatMap((shift) =>
          shift.shiftSignups.filter((signup) => signup.status === "confirmed").map((signup) => signup.userId),
        ),
      );
      return { members: data.members.filter((member) => !assigned.has(member.id)).map(memberRow) };
    },
    async getShelterMatesForShift(shiftId: string) {
      const client = getClient();
      let target: AdminShift | undefined;
      let cursor: string | undefined;
      do {
        // Unscoped on purpose: with neither year nor eventId the list is org-wide (ADR-132 exception),
        // which is what a lookup by id needs.
        const page = await client.shifts.adminList({ limit: 100, cursor });
        target = page.data.find((shift) => shift.id === shiftId);
        cursor = page.nextCursor ?? undefined;
      } while (!target && cursor);
      if (!target) return { signedUpUserIds: [], shelterMates: [] };
      const year = yearOfDate(target.shiftDate) ?? target.year;
      const data = await snapshot(client, target.eventId ? { eventId: target.eventId, year } : { year });
      const assigned =
        data.shifts
          .find((shift) => shift.id === shiftId)
          ?.shiftSignups.filter((signup) => signup.status === "signed_up" || signup.status === "confirmed")
          .map((signup) => signup.userId) ?? [];
      const shelterIds = new Set(
        data.members
          .filter((member) => assigned.includes(member.id))
          .flatMap((member) => member.shelters.map((shelter) => shelter.id)),
      );
      return {
        signedUpUserIds: assigned,
        shelterMates: data.members
          .filter((member) => !assigned.includes(member.id))
          .flatMap((member) =>
            member.shelters
              .filter((shelter) => shelterIds.has(shelter.id))
              .map((shelter) => ({
                user_id: member.id,
                profile: { id: member.id, name: member.name, email: member.email ?? "", status: "active" },
                shelter_name: shelter.name,
              })),
          ),
      };
    },
    async fetchRosterWithQuotas(year?: number) {
      const data = await snapshot(getClient(), yearScope(year));
      const groups = new Map<
        string | null,
        {
          shelterId: string | null;
          shelterName: string | null;
          members: Array<{
            id: string;
            name: string;
            arrival_date: string | null;
            departure_date: string | null;
            quota: ReturnType<typeof getMemberShiftQuotaStatus>;
          }>;
        }
      >();
      for (const member of data.members) {
        const shelter = member.shelters[0];
        const key = shelter?.id ?? null;
        const group: NonNullable<ReturnType<typeof groups.get>> = groups.get(key) ?? {
          shelterId: key,
          shelterName: shelter?.name ?? null,
          members: [],
        };
        group.members.push({
          id: member.id,
          name: member.name,
          arrival_date: member.arrivalDate,
          departure_date: member.departureDate,
          quota: getMemberShiftQuotaStatus(
            data.shifts.flatMap((shift) =>
              shift.shiftSignups
                .filter((signup) => signup.userId === member.id)
                .map((signup) => ({ status: signup.status ?? "", shift_type_name: shift.shiftType?.name ?? "" })),
            ),
          ),
        });
        groups.set(key, group);
      }
      return {
        roster: [...groups.values()]
          .sort((a, b) =>
            a.shelterId === null
              ? 1
              : b.shelterId === null
                ? -1
                : (a.shelterName ?? "").localeCompare(b.shelterName ?? ""),
          )
          .map((group) => ({ ...group, members: group.members.sort((a, b) => a.name.localeCompare(b.name)) })),
      };
    },
  };
}
