import type { DbSchema } from "@playa-os/db/client";
import { payments } from "@playa-os/db/schema";
import { and, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

import { assertValidPaymentAmount, assertValidPaymentStatus } from "../contracts/dues";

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
