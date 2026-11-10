import type { Tx } from "@playa-os/db";
import type { DbSchema } from "@playa-os/db/client";
import { duesCollections, duesPayments, payments } from "@playa-os/db/schema";
import { ConflictError } from "@playa-os/portal-infra/errors/errors";
import { and, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

import { ContractError } from "../contracts";
import {
  assertValidPaymentAmount,
  assertValidPaymentStatus,
  assertValidPaymentTransition,
  PAYMENT_STATUSES,
  type PaymentStatus,
} from "../contracts/dues";
import { assertEventsWritable, assertEventWritable } from "../org/event-writable";
import { lockOrgKeyShare } from "../participation/org-lock";
import type { PaymentReadScope } from "../payments/read-scope";
import { assertNotReversed, type ReversalGuardMessages } from "../payments/reversal-guard";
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

/** What a patch changes on the locked row; equal values are not edits, so retries pass. */
/**
 * Whole cents of a decimal amount, rounded half away from zero at the second decimal, the way
 * Postgres rounds into `numeric(10,2)`. It reads the decimal text, not float math: `1.005` is 101
 * cents here and `1.01` in Postgres, where `Math.round(1.005 * 100)` gives 100.
 */
function amountCents(amount: string | number): number {
  const text = typeof amount === "number" ? String(amount) : amount.trim();
  // An amount that passed assertValidPaymentAmount (0 < x <= 100000) prints in exponent form only
  // below 1e-6, which is 0 cents.
  if (/e/i.test(text)) return 0;
  const match = /^(-?)(\d*)(?:\.(\d*))?$/.exec(text);
  if (!match) throw new Error(`Invalid amount: ${text}`);
  const [, sign, whole = "", fraction = ""] = match;
  const digits = `${fraction}000`;
  const cents = Number(whole || "0") * 100 + Number(digits.slice(0, 2)) + (Number(digits[2]) >= 5 ? 1 : 0);
  return sign === "-" ? -cents : cents;
}

/** `amountCents` back as the `numeric(10,2)` text the column stores. */
function centsText(cents: number): string {
  const abs = Math.abs(cents);
  return `${cents < 0 ? "-" : ""}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

function duesPatch(
  current: { amount: string; paymentStatus: string | null; paymentMethod: string | null },
  input: UpdateDuesInput,
) {
  const sentCents = input.amount === undefined ? undefined : amountCents(input.amount);
  const amount =
    sentCents !== undefined && sentCents !== amountCents(current.amount) ? centsText(sentCents) : undefined;
  const paymentStatus =
    input.paymentStatus !== undefined && input.paymentStatus !== current.paymentStatus
      ? input.paymentStatus
      : undefined;
  const paymentMethod =
    input.paymentMethod !== undefined && input.paymentMethod !== current.paymentMethod
      ? input.paymentMethod
      : undefined;
  return {
    set: {
      ...(amount !== undefined ? { amount } : {}),
      ...(paymentStatus !== undefined ? { paymentStatus } : {}),
      ...(paymentMethod !== undefined ? { paymentMethod } : {}),
    },
    // New billing (ADR-132, playa-0i3qp.11.2.47): a new amount, or reopening the charge as pending.
    // Marking it succeeded, failed or refunded and relabelling the method are reconciliation.
    bills: amount !== undefined || paymentStatus === "pending",
  };
}

/**
 * Edit a dues payment root. On an archived event an edit that bills (a new amount, or a status back
 * to `pending`) is refused with `EventReadOnlyError`; reconciliation edits stay writable. One
 * transaction, in the lock order of context/knowledge/patterns/event-row-lock-order.md:
 * 1. the payment FOR NO KEY UPDATE (the UPDATE changes no foreign-key column, so no org or profile
 *    lock);
 * 2. its collection FOR KEY SHARE (a referenced row, before the event);
 * 3. only when the edit bills: every event the payment reaches, through the collection and through
 *    its `dues_payments` lines, FOR SHARE in id order (`assertEventsWritable`).
 *
 * The lines are read unlocked. The payment lock does not block a concurrent line insert (its foreign
 * key takes KEY SHARE); only reconciliation writers insert lines, so that gap is accepted.
 *
 * A new `paymentStatus` must be a `PAYMENT_TRANSITIONS` step from the locked row's status
 * (playa-0i3qp.11.2.52), checked under the payment lock so a concurrent writer cannot move the
 * status in between. An invalid step is a `ContractError` precondition: 400 on REST and embed.
 *
 * A move to `refunded` is refused before the table (playa-0i3qp.11.2.53): the refund path
 * (`refund` / `link_refund`, payments/admin.ts) owns `refunded_at`, the `dues_payments.refunded`
 * lines and the refund's lock order, and this edit sets none of them. `refunded` sent for a record
 * already refunded stays a no-op.
 */
export async function updateDuesRecord(
  client: PostgresJsDatabase<DbSchema>,
  orgId: string,
  paymentId: string,
  input: UpdateDuesInput,
): Promise<{ paymentId: string }> {
  if (input.amount !== undefined) assertValidPaymentAmount(input.amount);
  if (input.paymentStatus !== undefined) assertValidPaymentStatus(input.paymentStatus);

  return client.transaction(async (tx) => {
    const [existing] = await tx
      .select({
        id: payments.id,
        amount: payments.amount,
        paymentStatus: payments.paymentStatus,
        paymentMethod: payments.paymentMethod,
        duesCollectionId: payments.duesCollectionId,
        rawWebhookData: payments.rawWebhookData,
      })
      .from(payments)
      .where(and(eq(payments.id, paymentId), eq(payments.orgId, orgId)))
      .limit(1)
      .for("no key update");
    if (!existing) throw new Error("Dues record not found");
    if (input.paymentStatus !== undefined) {
      if (input.paymentStatus === "refunded" && existing.paymentStatus !== "refunded") {
        throw new ContractError(REFUND_THROUGH_REFUND_ACTION, "precondition");
      }
      assertValidPaymentTransition(lockedPaymentStatus(existing.paymentStatus), input.paymentStatus as PaymentStatus);
      // Under the row lock a void or manual refund of this payment also takes (playa-0i3qp.11.78).
      // Unreachable today: every move it guarded was to refunded, refused above (playa-0i3qp.11.2.53).
      if (input.paymentStatus !== existing.paymentStatus) {
        await assertNotReversed(tx, orgId, existing, STATUS_REVERSAL_MESSAGES);
      }
    }

    const patch = duesPatch(existing, input);
    if (patch.bills) await assertBilledEventsWritable(tx, orgId, existing);
    if (Object.keys(patch.set).length === 0) return { paymentId: existing.id };

    const [record] = await tx
      .update(payments)
      .set(patch.set)
      .where(and(eq(payments.id, paymentId), eq(payments.orgId, orgId)))
      .returning({ id: payments.id });
    if (!record) throw new Error("Failed to update dues record");
    return { paymentId: record.id };
  });
}

/** The locked row's status as a `PaymentStatus`, null when unset; an unknown stored value refuses the edit. */
function lockedPaymentStatus(status: string | null): PaymentStatus | null {
  if (status === null) return null;
  if ((PAYMENT_STATUSES as readonly string[]).includes(status)) return status as PaymentStatus;
  throw new ContractError(`Current payment status '${status}' is not recognised; it cannot be changed`, "precondition");
}

/**
 * A status change must not undo a manual reversal: marking a void or manual refund entry refunded
 * restores the money it reversed, and marking the original refunded reverses it twice.
 */
const STATUS_REVERSAL_MESSAGES: ReversalGuardMessages = {
  reversalEntry: "A void or refund entry's status cannot be changed",
  alreadyReversed: "This payment was already voided or refunded in the ledger; its status cannot be changed",
};

export const REFUND_THROUGH_REFUND_ACTION =
  "A dues edit cannot mark a payment refunded; use the refund or link_refund action (POST /api/v1/admin/payments/operations), which records refunded_at and the refunded dues lines";

export const MISSING_DUES_COLLECTION = "Dues collection reference is missing; repair it before changing billing";

/** The collection KEY SHARE, then every event the payment reaches FOR SHARE in id order. */
async function assertBilledEventsWritable(
  tx: Tx,
  orgId: string,
  payment: { id: string; duesCollectionId: string | null },
): Promise<void> {
  const eventIds: (string | null)[] = [];
  if (payment.duesCollectionId) {
    const [collection] = await tx
      .select({ eventId: duesCollections.eventId })
      .from(duesCollections)
      .where(and(eq(duesCollections.orgId, orgId), eq(duesCollections.id, payment.duesCollectionId)))
      .limit(1)
      .for("key share");
    // The (org_id, dues_collection_id) foreign key is NOT VALID, so an older row can point at a
    // collection that is gone. Billing would then skip that collection's event check; refuse it.
    if (!collection) throw new ConflictError(MISSING_DUES_COLLECTION);
    eventIds.push(collection.eventId);
  }
  const lines = await tx
    .selectDistinct({ eventId: duesPayments.eventId })
    .from(duesPayments)
    .where(and(eq(duesPayments.orgId, orgId), eq(duesPayments.paymentId, payment.id)));
  eventIds.push(...lines.map((line) => line.eventId));
  await assertEventsWritable(tx, orgId, eventIds);
}
