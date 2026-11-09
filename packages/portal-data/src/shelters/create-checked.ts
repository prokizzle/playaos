import { createShelter, type Tx } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { NotFoundError } from "@playa-os/portal-infra/errors/errors";

import { assertEventWritable } from "../org/event-writable";
import { lockOrgKeyShare } from "../participation/org-lock";
import { lockShelterProfiles } from "./profile-lock";

type ShelterCreate = Parameters<typeof createShelter>[1];
type CreatedShelter = Awaited<ReturnType<typeof createShelter>>;

/**
 * Create a shelter for its owner, refusing an archived event inside the insert's transaction
 * (ADR-132, playa-0i3qp.11.2.43). The REST and MCP creates resolve their scope in write mode first.
 * That is a fast-fail only: an archive committed between it and the insert would otherwise go
 * unchecked.
 *
 * Lock order (context/knowledge/patterns/event-row-lock-order.md): the org FOR KEY SHARE, the owner
 * profile FOR NO KEY UPDATE, the event FOR SHARE until commit, then the insert. The insert takes the
 * owner FOR KEY SHARE through `owner_user_id`. A registration holds its member's profile FOR UPDATE
 * and then waits for the event, so a create that held the event first and reached the profile only
 * at its insert could deadlock with it (40P01). An annual shelter (`eventId` null) passes the event
 * check.
 *
 * The owner id is lowercased once: the create schemas accept any UUID case, but the profile lock
 * returns Postgres' lowercase ids, so a mixed-case owner would otherwise miss its own lock.
 */
export async function createShelterChecked(orgId: string, data: ShelterCreate, check: ShelterCreateCheck = {}) {
  const ownerUserId = data.ownerUserId.toLowerCase();
  const row = { ...data, ownerUserId };
  return dbAdmin.transaction(async (tx) => {
    await lockOrgKeyShare(tx, orgId);
    const locked = await lockShelterProfiles(tx, orgId, [ownerUserId]);
    if (!locked.has(ownerUserId)) throw new NotFoundError("Owner", data.ownerUserId);
    await assertEventWritable(tx, orgId, data.eventId ?? check.writableEventId ?? null);
    await check.beforeInsert?.(tx);
    const shelter = await createShelter(orgId, row, tx);
    await check.afterInsert?.(tx, shelter);
    return shelter;
  });
}

export interface ShelterCreateCheck {
  /**
   * The event a year-only create resolved to when it still stores an annual row (MCP
   * `playaos_create_shelter`). It is locked and checked like `eventId`, so an archive of the year's
   * only event that commits after the resolve still refuses the create, but it is never stored.
   */
  writableEventId?: string | null;
  /**
   * Runs on the create's transaction after the locks and the event check, before the insert. A
   * caller's own preconditions (a duplicate shelter, a missing fee tier) go here, so they are read
   * under the same locks as the insert. Throw to refuse; nothing is written.
   */
  beforeInsert?: (tx: Tx) => Promise<void>;
  /** Runs on the same transaction after the insert: rows that depend on the new shelter. */
  afterInsert?: (tx: Tx, shelter: CreatedShelter) => Promise<void>;
}
