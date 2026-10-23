import type { AdminShift, PlayaOSClient, ShiftPlannerData } from "@playaos/api-client";

import { getMemberShiftQuotaStatus, validateShiftAssignment } from "@/app/(portal)/admin/shifts/utils";

async function snapshot(client: PlayaOSClient, year?: number) {
  const data = await client.shifts.planner(year === undefined ? undefined : { year });
  const shifts: AdminShift[] = [];
  let cursor: string | undefined;
  do {
    const page = await client.shifts.adminList({ year: data.year, limit: 100, cursor });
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

export function buildShiftPlannerReads(getClient: () => PlayaOSClient) {
  return {
    async getAvailableMembersForShift(date: string) {
      const data = await getClient().shifts.planner({ year: Number(date.slice(0, 4)) });
      return { members: data.members.map(memberRow).filter((member) => validateShiftAssignment(date, member).valid) };
    },
    async getAvailableSheltersForShift(date: string) {
      const data = await getClient().shifts.planner({ year: Number(date.slice(0, 4)) });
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
    async getUnassignedMembers() {
      const data = await snapshot(getClient());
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
        const page = await client.shifts.adminList({ limit: 100, cursor });
        target = page.data.find((shift) => shift.id === shiftId);
        cursor = page.nextCursor ?? undefined;
      } while (!target && cursor);
      if (!target) return { signedUpUserIds: [], shelterMates: [] };
      const data = await snapshot(client, Number(target.shiftDate.slice(0, 4)));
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
    async fetchRosterWithQuotas() {
      const data = await snapshot(getClient());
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
