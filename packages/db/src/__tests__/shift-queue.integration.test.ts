import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { dbAdmin } from "../client";
import { lockShiftRows, promoteShiftWaitlist } from "../queries/shift-queue";
import { organizations, profiles, shiftSignups, shifts, shiftTypes } from "../schema/schema";

const required = process.env.REQUIRE_RLS_TESTS === "1";
if (
  required &&
  (!process.env.DATABASE_URL ||
    !["localhost", "127.0.0.1", "::1", "[::1]"].includes(new URL(process.env.DATABASE_URL).hostname))
) {
  throw new Error("Shift queue integration requires an explicitly provisioned local DATABASE_URL");
}
describe.skipIf(!required)("atomic shift queue reconciliation against local Postgres", () => {
  it("fills stranded capacity oldest first, skips canceled rows, observes capacity changes and refuses past promotions", async () => {
    const rollback = new Error("queue-test-rollback");
    await expect(
      dbAdmin.transaction(async (tx) => {
        const orgId = crypto.randomUUID();
        const typeId = crypto.randomUUID();
        const shiftId = crypto.randomUUID();
        const otherShiftId = crypto.randomUUID();
        await tx.insert(organizations).values({ id: orgId, name: "Queue test", slug: `queue-${orgId}` });
        const people = Array.from({ length: 10 }, () => crypto.randomUUID());
        await tx.insert(profiles).values(people.map((id) => ({ id, orgId, referralCode: id.slice(0, 8) })));
        await tx.insert(shiftTypes).values({ id: typeId, orgId, name: "Queue test" });
        await tx.insert(shifts).values(
          [shiftId, otherShiftId].map((id) => ({
            id,
            orgId,
            shiftTypeId: typeId,
            year: 2099,
            shiftDate: "2099-08-30",
            maxSlots: 3,
          })),
        );
        const ids = Array.from({ length: 10 }, () => crypto.randomUUID());
        await tx.insert(shiftSignups).values(
          ids.map((id, i) => ({
            id,
            orgId,
            shiftId,
            userId: people[i],
            waitlistedAt: i === 0 ? null : `2026-01-0${i}T00:00:00Z`,
            canceledAt: i === 1 ? "2026-01-01T01:00:00Z" : null,
          })),
        );
        const locked = await lockShiftRows(tx, orgId, [otherShiftId, shiftId, shiftId]);
        expect(locked.map((row) => row.id)).toEqual([shiftId, otherShiftId].sort());
        expect(await promoteShiftWaitlist(tx, orgId, shiftId)).toEqual([ids[2], ids[3]]);
        expect(await promoteShiftWaitlist(tx, orgId, shiftId)).toEqual([]);
        await tx
          .update(shifts)
          .set({ maxSlots: 5 })
          .where(and(eq(shifts.id, shiftId), eq(shifts.orgId, orgId)));
        expect(await promoteShiftWaitlist(tx, orgId, shiftId)).toEqual([ids[4], ids[5]]);
        await tx
          .update(shifts)
          .set({ maxSlots: 6, shiftDate: "2000-01-01" })
          .where(and(eq(shifts.id, shiftId), eq(shifts.orgId, orgId)));
        expect(await promoteShiftWaitlist(tx, orgId, shiftId)).toEqual([]);
        const stored = await tx.select().from(shiftSignups).where(eq(shiftSignups.orgId, orgId));
        expect(stored.find((row) => row.id === ids[1])?.waitlistedAt).not.toBeNull();
        expect(stored.find((row) => row.id === ids[6])?.waitlistedAt).not.toBeNull();
        await tx
          .update(shifts)
          .set({ maxSlots: null, shiftDate: "2099-08-30" })
          .where(and(eq(shifts.id, shiftId), eq(shifts.orgId, orgId)));
        expect(await promoteShiftWaitlist(tx, orgId, shiftId, { nullCapacity: 2 })).toEqual([]);
        expect(await promoteShiftWaitlist(tx, orgId, shiftId)).toEqual([ids[6]]);
        expect(await promoteShiftWaitlist(tx, orgId, shiftId, { nullCapacity: null })).toEqual([
          ids[7],
          ids[8],
          ids[9],
        ]);
        expect(await promoteShiftWaitlist(tx, crypto.randomUUID(), shiftId)).toEqual([]);
        throw rollback;
      }),
    ).rejects.toBe(rollback);
  });
});
