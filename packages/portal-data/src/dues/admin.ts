import type { DbSchema } from "@playa-os/db/client";
import { duesCollections, payments } from "@playa-os/db/schema";
import { and, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

import { assertValidPaymentAmount, assertValidPaymentStatus } from "../contracts/dues";
import { assertEventWritable } from "../org/event-writable";
import { lockOrgKeyShare } from "../participation/org-lock";
import type { PaymentReadScope } from "../payments/read-scope";
import { lockShelterProfiles } from "../shelters/profile-lock";

export interface CreateDuesInput {
  userId: string;
  amount: number;
  paymentMethod?: string;
  duesCollectionId?: string;
}

export interface UpdateDuesInput {
  amount?: number;
  paymentStatus?: string;
  paymentMethod?: string;
}

/** Why a dues record was not created. An archived event is thrown as `EventReadOnlyError`. */
export type CreateDuesRefusal = "member_not_found" | "collection_not_found" | "out_of_scope";

export type CreateDuesResult = { ok: true; paymentId: string } | { ok: false; reason: CreateDuesRefusal };

/**
 * Create a manual dues record: a new pending charge (playa-0i3qp.11.2.46). The record is an org-wide
 * payment root (ADR-129), so an event or year only constrains its collection: an event's own
 * collection, or a year's annual (no event) one.
 *
 * A new charge is not reconciliation (ADR-132), so a collection of an archived event is refused with
 * `EventReadOnlyError`; admins unarchive the event to bill late. One transaction, in the lock order of
 * context/knowledge/patterns/event-row-lock-order.md:
 * 1. org FOR KEY SHARE;
 * 2. the member's profile FOR NO KEY UPDATE (`payments.user_id`);
 * 3. the collection FOR KEY SHARE (`payments_dues_collection_same_org_fkey`), a referenced-row key
 *    share before the event. Its `event_id` is in the (org, event, id) unique key, so re-pointing it
 *    waits for this write;
 * 4. the collection's event FOR SHARE (`assertEventWritable`), so an archive in flight waits;
 * 5. the insert.
 */
export async function createDuesRecord(
  client: PostgresJsDatabase<DbSchema>,
  orgId: string,
  input: CreateDuesInput,
  scope?: PaymentReadScope,
): Promise<CreateDuesResult> {
  assertValidPaymentAmount(input.amount);

  return client.transaction(async (tx) => {
    await lockOrgKeyShare(tx, orgId);
    const locked = await lockShelterProfiles(tx, orgId, [input.userId]);
    if (!locked.has(input.userId)) return { ok: false, reason: "member_not_found" };

    if (input.duesCollectionId) {
      const [collection] = await tx
        .select({ eventId: duesCollections.eventId, campYear: duesCollections.campYear })
        .from(duesCollections)
        .where(and(eq(duesCollections.id, input.duesCollectionId), eq(duesCollections.orgId, orgId)))
        .limit(1)
        .for("key share");
      if (!collection) return { ok: false, reason: "collection_not_found" };
      if (!collectionInScope(collection, scope)) return { ok: false, reason: "out_of_scope" };
      await assertEventWritable(tx, orgId, collection.eventId);
    }

    const [record] = await tx
      .insert(payments)
      .values({
        orgId,
        userId: input.userId,
        amount: String(input.amount),
        paymentMethod: input.paymentMethod ?? "manual",
        paymentStatus: "pending",
        duesCollectionId: input.duesCollectionId ?? null,
      })
      .returning({ id: payments.id });

    if (!record) throw new Error("Failed to create dues record");
    return { ok: true, paymentId: record.id };
  });
}

/** Whether a collection belongs to the requested event or year. No scope accepts any collection. */
function collectionInScope(
  collection: { eventId: string | null; campYear: number | null },
  scope: PaymentReadScope | undefined,
): boolean {
  if (!scope) return true;
  return scope.eventId
    ? collection.eventId === scope.eventId
    : collection.eventId === null && collection.campYear === scope.year;
}

export async function updateDuesRecord(
  client: PostgresJsDatabase<DbSchema>,
  orgId: string,
  paymentId: string,
  input: UpdateDuesInput,
): Promise<{ paymentId: string }> {
  const existing = await client.query.payments.findFirst({
    columns: { id: true },
    where: and(eq(payments.id, paymentId), eq(payments.orgId, orgId)),
  });
  if (!existing) throw new Error("Dues record not found");

  if (input.amount !== undefined) {
    assertValidPaymentAmount(input.amount);
  }
  if (input.paymentStatus !== undefined) {
    assertValidPaymentStatus(input.paymentStatus);
  }

  const [record] = await client
    .update(payments)
    .set({
      ...(input.amount !== undefined ? { amount: String(input.amount) } : {}),
      ...(input.paymentStatus !== undefined ? { paymentStatus: input.paymentStatus } : {}),
      ...(input.paymentMethod !== undefined ? { paymentMethod: input.paymentMethod } : {}),
    })
    .where(and(eq(payments.id, paymentId), eq(payments.orgId, orgId)))
    .returning({ id: payments.id });

  if (!record) throw new Error("Failed to update dues record");
  return { paymentId: record.id };
}
