import type { DbSchema } from "@playa-os/db/client";
import { duesCollections, payments } from "@playa-os/db/schema";
import { and, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

import { assertValidPaymentAmount, assertValidPaymentStatus } from "../contracts/dues";
import type { PaymentReadScope } from "../payments/read-scope";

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

/**
 * Where a manual dues record's collection stands. The record is an org-wide payment root (ADR-129),
 * so an event or year only constrains the collection: an event's own collection, or a year's annual
 * (no event) one.
 */
export async function checkDuesCollectionScope(
  client: PostgresJsDatabase<DbSchema>,
  orgId: string,
  collectionId: string,
  scope?: PaymentReadScope,
): Promise<"ok" | "not_found" | "out_of_scope"> {
  const collection = await client.query.duesCollections.findFirst({
    columns: { eventId: true, campYear: true },
    where: and(eq(duesCollections.id, collectionId), eq(duesCollections.orgId, orgId)),
  });
  if (!collection) return "not_found";
  if (!scope) return "ok";
  const inScope = scope.eventId
    ? collection.eventId === scope.eventId
    : collection.eventId === null && collection.campYear === scope.year;
  return inScope ? "ok" : "out_of_scope";
}

export async function createDuesRecord(
  client: PostgresJsDatabase<DbSchema>,
  orgId: string,
  input: CreateDuesInput,
): Promise<{ paymentId: string }> {
  assertValidPaymentAmount(input.amount);

  const [record] = await client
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
  return { paymentId: record.id };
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
