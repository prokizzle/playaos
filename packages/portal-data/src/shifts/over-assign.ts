import { resolveSelfSignupCapacity, type Tx } from "@playa-os/db";
import { shiftSignups } from "@playa-os/db/schema";
import { logInfo } from "@playa-os/portal-infra/errors/logger";
import { and, count, eq, isNull } from "drizzle-orm";

/**
 * Record an admin assignment that took a shift past its capacity (playa-0i3qp.5). Admin
 * assignment keeps its explicit over-assign override, while member signup is hard-capped, so
 * this is the trail for the override. Call it under the shift lock, after the insert. Logs ids only.
 */
export async function logShiftOverAssign(
  tx: Tx,
  input: { orgId: string; shiftId: string; maxSlots: number | null; actorProfileId: string | null },
): Promise<void> {
  const capacity = resolveSelfSignupCapacity(input.maxSlots);
  const [row] = await tx
    .select({ active: count() })
    .from(shiftSignups)
    .where(
      and(
        eq(shiftSignups.orgId, input.orgId),
        eq(shiftSignups.shiftId, input.shiftId),
        isNull(shiftSignups.canceledAt),
        isNull(shiftSignups.waitlistedAt),
      ),
    );
  const active = Number(row?.active ?? 0);
  if (active <= capacity) return;
  logInfo("Shift over-assigned by admin", {
    action: "shifts/over-assign",
    extra: { orgId: input.orgId, shiftId: input.shiftId, actorProfileId: input.actorProfileId, active, capacity },
  });
}
