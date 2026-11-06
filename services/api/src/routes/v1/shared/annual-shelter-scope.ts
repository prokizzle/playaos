import { dbAdmin } from "@playa-os/db/client";
import { shelterAssignments, shelters } from "@playa-os/db/schema";
import { and, eq, isNull } from "drizzle-orm";

import { NotFoundError } from "../../../lib/errors";

/**
 * Scope as returned by `resolveOptionalEventIdentity`: `{ eventId }`, `{ year }` (annual) or `{}`.
 * Only `{ year }` needs these guards. The shelter services enforce `eventId` themselves, and with
 * no event they take the scope from the shelter, so a request that resolved to an annual year
 * would otherwise reach an event shelter or another year's annual one (ADR-132).
 */
interface RequestedScope {
  eventId?: string;
  year?: number;
}

function annualYear(scope: RequestedScope): number | undefined {
  return scope.eventId ? undefined : scope.year;
}

/** 404 unless the shelter is an annual shelter of the requested year. */
export async function requireShelterInAnnualScope(
  orgId: string,
  shelterId: string,
  scope: RequestedScope,
): Promise<void> {
  const year = annualYear(scope);
  if (year === undefined) return;
  const shelter = await dbAdmin.query.shelters.findFirst({
    where: and(
      eq(shelters.orgId, orgId),
      eq(shelters.id, shelterId),
      isNull(shelters.eventId),
      eq(shelters.year, year),
    ),
    columns: { id: true },
  });
  if (!shelter) throw new NotFoundError("Shelter", shelterId);
}

/** 404 unless the assignment belongs to an annual shelter of the requested year. */
export async function requireAssignmentInAnnualScope(
  orgId: string,
  assignmentId: string,
  scope: RequestedScope,
): Promise<void> {
  const year = annualYear(scope);
  if (year === undefined) return;
  const [row] = await dbAdmin
    .select({ id: shelterAssignments.id })
    .from(shelterAssignments)
    .innerJoin(shelters, and(eq(shelters.id, shelterAssignments.shelterId), eq(shelters.orgId, orgId)))
    .where(
      and(
        eq(shelterAssignments.orgId, orgId),
        eq(shelterAssignments.id, assignmentId),
        isNull(shelterAssignments.eventId),
        isNull(shelters.eventId),
        eq(shelters.year, year),
      ),
    )
    .limit(1);
  if (!row) throw new NotFoundError("Assignment", assignmentId);
}
