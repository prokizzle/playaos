import type { DbSchema } from "@playa-os/db/client";
import { interviewerAvailability } from "@playa-os/db/schema";
import { and, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

export interface AvailabilityWindow {
  dayOfWeek: number;
  startTime: string;
  endTime: string;
}

export interface SetAvailabilityInput {
  windows: AvailabilityWindow[];
}

function toDbValues(orgId: string, interviewerId: string, windows: AvailabilityWindow[]) {
  return windows.map((w) => ({
    orgId,
    interviewerId,
    dayOfWeek: w.dayOfWeek,
    startTime: w.startTime,
    endTime: w.endTime,
    timezone: "America/Los_Angeles",
  }));
}

/** Get availability windows for an interviewer. */
export async function getInterviewerAvailability(
  client: PostgresJsDatabase<DbSchema>,
  orgId: string,
  interviewerId: string,
): Promise<AvailabilityWindow[]> {
  const rows = await client
    .select({
      dayOfWeek: interviewerAvailability.dayOfWeek,
      startTime: interviewerAvailability.startTime,
      endTime: interviewerAvailability.endTime,
    })
    .from(interviewerAvailability)
    .where(and(eq(interviewerAvailability.orgId, orgId), eq(interviewerAvailability.interviewerId, interviewerId)))
    .orderBy(interviewerAvailability.dayOfWeek, interviewerAvailability.startTime);

  return rows.map((r) => ({
    dayOfWeek: r.dayOfWeek,
    startTime: r.startTime,
    endTime: r.endTime,
  }));
}

/** Replace availability windows for an interviewer atomically (delete + re-insert). */
export async function setInterviewerAvailability(
  client: PostgresJsDatabase<DbSchema>,
  orgId: string,
  interviewerId: string,
  input: SetAvailabilityInput,
): Promise<{ count: number }> {
  return client.transaction(async (tx) => {
    await tx
      .delete(interviewerAvailability)
      .where(and(eq(interviewerAvailability.orgId, orgId), eq(interviewerAvailability.interviewerId, interviewerId)));

    if (input.windows.length === 0) return { count: 0 };

    const rows = await tx
      .insert(interviewerAvailability)
      .values(toDbValues(orgId, interviewerId, input.windows))
      .returning({ id: interviewerAvailability.id });

    return { count: rows.length };
  });
}
