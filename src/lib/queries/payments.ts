import { and, eq, type SQL } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import { feeAssignments, payments, userPaymentStatus } from "@/lib/drizzle/schema/schema";

type PaymentFilters = {
  userId?: string;
  paymentMethod?: string;
};

type FeeAssignmentFilters = {
  userId?: string;
  year?: number;
  feeTierId?: string;
};

/**
 * Get a payment by ID.
 */
export async function getPaymentById(id: string, orgId: string) {
  return db.query.payments.findFirst({
    where: and(eq(payments.id, id), eq(payments.orgId, orgId)),
  });
}

/**
 * List payments with optional filters.
 */
export async function listPayments(orgId: string, filters: PaymentFilters = {}) {
  const conditions: SQL[] = [eq(payments.orgId, orgId)];

  if (filters.userId) {
    conditions.push(eq(payments.userId, filters.userId));
  }
  if (filters.paymentMethod) {
    conditions.push(eq(payments.paymentMethod, filters.paymentMethod));
  }

  return db.query.payments.findMany({
    where: and(...conditions),
  });
}

/**
 * Get total payments for a user.
 * Returns payment rows with amounts; sum client-side.
 */
export async function sumPaymentsForUser(userId: string, orgId: string) {
  return db.query.payments.findMany({
    columns: { amount: true },
    where: and(eq(payments.userId, userId), eq(payments.orgId, orgId)),
  });
}

/**
 * Get fee assignment for a user in a given year.
 */
export async function getFeeAssignment(userId: string, year: number, orgId: string) {
  return db.query.feeAssignments.findFirst({
    where: and(eq(feeAssignments.userId, userId), eq(feeAssignments.year, year), eq(feeAssignments.orgId, orgId)),
    with: {
      feeTier: true,
    },
  });
}

/**
 * List fee assignments with optional filters.
 */
export async function listFeeAssignments(orgId: string, filters: FeeAssignmentFilters = {}) {
  const conditions: SQL[] = [eq(feeAssignments.orgId, orgId)];

  if (filters.userId) {
    conditions.push(eq(feeAssignments.userId, filters.userId));
  }
  if (filters.year) {
    conditions.push(eq(feeAssignments.year, filters.year));
  }
  if (filters.feeTierId) {
    conditions.push(eq(feeAssignments.feeTierId, filters.feeTierId));
  }

  return db.query.feeAssignments.findMany({
    where: and(...conditions),
    with: {
      feeTier: true,
    },
  });
}

/**
 * Get user payment status view data.
 * This view combines fee assignments, payments, and calculates balance.
 */
export async function getUserPaymentStatus(orgId: string, userId?: string, year?: number) {
  const conditions: SQL[] = [eq(userPaymentStatus.orgId, orgId)];

  if (userId) {
    conditions.push(eq(userPaymentStatus.userId, userId));
  }
  if (year) {
    conditions.push(eq(userPaymentStatus.year, year));
  }

  return db
    .select()
    .from(userPaymentStatus)
    .where(and(...conditions));
}
