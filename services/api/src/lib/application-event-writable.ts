/**
 * Annotation writes on an application (notes, tags, scores) refuse an archived event (ADR-128/132).
 * The application is keyed by id, so its own `event_id` decides. One transaction, in the lock
 * lattice order (context/knowledge/patterns/event-row-lock-order.md): org FOR KEY SHARE, then the
 * application row FOR NO KEY UPDATE, then the event FOR SHARE, then the write. So an archive cannot
 * land between the check and the write, and a tag write cannot cycle with a transition (which
 * holds the application row, then waits for the profile) and registration (which holds the
 * profile, then waits for the event FOR UPDATE).
 *
 * A missing application is left to the write, which answers its own `not_found`.
 */

import type { Tx } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { lockApplicationForEventWrite } from "@playa-os/portal-data/applications/event-write-lock";

import { assertRowEventWritable } from "./event-writable";

export async function withWritableApplicationEvent<T>(
  orgId: string,
  applicationId: string,
  write: (tx: Tx) => Promise<T>,
): Promise<T> {
  return dbAdmin.transaction(async (tx) => {
    const application = await lockApplicationForEventWrite(tx, orgId, applicationId);
    if (application) await assertRowEventWritable(tx, orgId, application.eventId);
    return write(tx);
  });
}
