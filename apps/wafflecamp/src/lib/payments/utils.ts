export const BASE_DUES_TYPES = ["base_dues", "standard_dues", "supporter_dues", "patron_dues"] as const;

export type BaseDuesType = (typeof BASE_DUES_TYPES)[number];

export function isBaseDuesType(duesType: string | null | undefined): duesType is BaseDuesType {
  return duesType != null && (BASE_DUES_TYPES as readonly string[]).includes(duesType);
}

export interface PaymentTransaction {
  id: string;
  userId: string | null;
  date: string | null;
  memberName: string;
  memberEmail: string;
  description: string | null;
  duesType: string | null;
  amount: number;
  paymentMethod: string;
  status: string;
  paidByName?: string | null;
  paymentId?: string | null;
}

export interface PaymentStats {
  totalCollected: number;
  transactionCount: number;
  uniqueMembers: number;
}

export interface TypeBreakdownItem {
  duesType: string | null;
  type: string;
  count: number;
  total: number;
}

/**
 * Check if a payment transaction has been successfully collected
 */
export function isCollectedTransaction(tx: PaymentTransaction | { status: string }) {
  return tx.status === "succeeded";
}

/**
 * Computes overall stats from a list of transactions.
 */
export function computeStats(transactions: PaymentTransaction[]): PaymentStats {
  const collectedTransactions = transactions.filter(isCollectedTransaction);
  const uniqueMemberKeys = new Set<string>();

  for (const tx of collectedTransactions) {
    const memberKey = tx.userId ?? tx.memberEmail;
    if (memberKey) uniqueMemberKeys.add(memberKey);
  }

  return {
    totalCollected: collectedTransactions.reduce((sum, tx) => sum + tx.amount, 0),
    transactionCount: collectedTransactions.length,
    uniqueMembers: uniqueMemberKeys.size,
  };
}

/**
 * Format dues type into a readable label.
 */
export function labelForDuesType(duesType: string | null) {
  return duesType?.replace(/_/g, " ") || "Other";
}

/**
 * Computes the type breakdown for the dashboard.
 */
export function computeTypeBreakdown(
  transactions: PaymentTransaction[],
  initialBreakdown: TypeBreakdownItem[],
): TypeBreakdownItem[] {
  const totalsByType = new Map<string, { count: number; total: number }>();

  for (const tx of transactions.filter(isCollectedTransaction)) {
    const key = tx.duesType ?? "other";
    const current = totalsByType.get(key) ?? { count: 0, total: 0 };
    totalsByType.set(key, {
      count: current.count + 1,
      total: current.total + tx.amount,
    });
  }

  const seenTypes = new Set<string>();
  const merged = initialBreakdown.map((item) => {
    const key = item.duesType ?? "other";
    const computed = totalsByType.get(key);
    seenTypes.add(key);
    return {
      ...item,
      count: computed?.count ?? 0,
      total: computed?.total ?? 0,
    };
  });

  for (const [duesType, computed] of totalsByType.entries()) {
    if (seenTypes.has(duesType)) continue;
    merged.push({
      duesType: duesType === "other" ? null : duesType,
      type: labelForDuesType(duesType === "other" ? null : duesType),
      count: computed.count,
      total: computed.total,
    });
  }

  return merged;
}

/**
 * Upsert a transaction in the local state array.
 */
export function upsertTransaction(transactions: PaymentTransaction[], tx: PaymentTransaction): PaymentTransaction[] {
  const existingIndex = transactions.findIndex((existing) => existing.id === tx.id);
  if (existingIndex === -1) return [tx, ...transactions];

  const next = [...transactions];
  next[existingIndex] = tx;
  return next;
}
