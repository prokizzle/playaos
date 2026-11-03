import "server-only";

import { dbAdmin } from "@playa-os/db/client";
import { memberCommitments } from "@playa-os/db/schema";
import { and, eq, isNull } from "drizzle-orm";

type CommitmentValue = number | boolean;

/**
 * Server-only loader — never export this from a "use server" file, where it would be
 * callable as a Server Action with caller-supplied org and member ids.
 *
 * Loads a member's persisted commitment values for the given year as a
 * `{ commitmentId: value }` map. Values are returned as the raw `jsonb` —
 * consumers know the expected type from the matching CommitmentDef.
 */
export async function getMemberCommitmentValues(
  orgId: string,
  userId: string,
  year: number,
  eventId?: string,
): Promise<Record<string, CommitmentValue>> {
  const rows = await dbAdmin
    .select({
      commitmentId: memberCommitments.commitmentId,
      value: memberCommitments.value,
    })
    .from(memberCommitments)
    .where(
      and(
        eq(memberCommitments.memberId, userId),
        eq(memberCommitments.orgId, orgId),
        eventId
          ? eq(memberCommitments.eventId, eventId)
          : and(eq(memberCommitments.year, year), isNull(memberCommitments.eventId)),
      ),
    );

  const out: Record<string, CommitmentValue> = {};
  for (const row of rows) {
    // `value` is jsonb — at runtime it's `number | boolean` per the
    // commitment dataType. Cast through unknown to keep TS honest without
    // re-validating here (write path enforces the invariant).
    out[row.commitmentId] = row.value as unknown as CommitmentValue;
  }
  return out;
}
