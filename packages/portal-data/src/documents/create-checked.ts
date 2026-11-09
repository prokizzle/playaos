import { type CreateDocumentInput, createDocument } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";

import { assertEventWritable } from "../org/event-writable";
import { lockOrgKeyShare } from "../participation/org-lock";

/**
 * Create a camp document, refusing an archived event inside the insert's transaction (ADR-132,
 * playa-0i3qp.11.2.43). The REST and MCP creates resolve their scope in write mode first. That is
 * a fast-fail only: an archive committed between it and the insert would otherwise go unchecked.
 *
 * Lock order (context/knowledge/patterns/event-row-lock-order.md): the org FOR KEY SHARE, then the
 * event FOR SHARE until commit, then the insert. A document references no profile, so there is no
 * profile step. An annual document (`eventId` null) passes the event check.
 */
export async function createDocumentChecked(input: CreateDocumentInput) {
  return dbAdmin.transaction(async (tx) => {
    await lockOrgKeyShare(tx, input.orgId);
    await assertEventWritable(tx, input.orgId, input.eventId ?? null);
    return createDocument(input, tx);
  });
}
