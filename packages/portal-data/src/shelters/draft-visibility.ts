import type { Tx } from "@playa-os/db";
import { events } from "@playa-os/db/schema";
import { and, eq } from "drizzle-orm";

/**
 * Whether a row's event is a draft. A caller who may not see drafts (ADR-128) gets such a row as not
 * found, before any 400 or 403 that would confirm it exists (playa-0i3qp.11.138).
 */
export async function isDraftEvent(db: Pick<Tx, "query">, orgId: string, eventId: string | null): Promise<boolean> {
  if (eventId === null) return false;
  const event = await db.query.events.findFirst({
    where: and(eq(events.id, eventId), eq(events.orgId, orgId)),
    columns: { status: true },
  });
  return event?.status === "draft";
}
