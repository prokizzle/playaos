"use server";

import { dbAdmin } from "@playa-os/db/client";
import { shiftSignups } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { signUpMemberForShift } from "@playa-os/portal-data/shifts/signup-guards";
import { invalidate } from "@playa-os/portal-infra/cache";
import { NotFoundError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, eq } from "drizzle-orm";

/** Member self-signup for a published shift. Every guard lives in the shared
 *  `signUpMemberForShift` (PLA-979) — self-signup is simply the case where the actor
 *  and the target are the same member. */
export async function signUpForShift(shiftId: string) {
  return withErrorHandling(
    async () => {
      const { orgId, userId } = await requireOrgContext();
      await signUpMemberForShift({ orgId, targetProfileId: userId, actorProfileId: userId, shiftId });
      invalidate.memberShifts();
    },
    { action: "signUpForShift" },
  );
}

/** Cancel the member's own signup (scoped to the caller — cannot cancel another member's signup). */
export async function cancelShiftSignup(signupId: string) {
  return withErrorHandling(
    async () => {
      const { orgId, userId } = await requireOrgContext();

      const signup = await dbAdmin.query.shiftSignups.findFirst({
        columns: { id: true, userId: true },
        where: and(eq(shiftSignups.id, signupId), eq(shiftSignups.orgId, orgId)),
      });
      if (!signup || signup.userId !== userId) throw new NotFoundError("Signup");

      await dbAdmin.delete(shiftSignups).where(and(eq(shiftSignups.id, signupId), eq(shiftSignups.orgId, orgId)));

      invalidate.memberShifts();
    },
    { action: "cancelShiftSignup" },
  );
}
