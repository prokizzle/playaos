import type { DuesTypeMember } from "./dues-page.types";

export interface DuesPaymentMemberRow {
  duesType: string | null;
  userId: string | null;
  name: string | null;
  email: string | null;
  total: string | null;
}

/**
 * Groups clean dues_payment rows by dues_type for the revenue detail modal (PLA-215).
 * Sums multiple line items for the same member within a type.
 */
export function groupMembersByDuesType(rows: readonly DuesPaymentMemberRow[]): Record<string, DuesTypeMember[]> {
  const byType = new Map<string, Map<string, DuesTypeMember>>();

  for (const row of rows) {
    const duesType = row.duesType;
    const userId = row.userId;
    if (!duesType || !userId) continue;

    let members = byType.get(duesType);
    if (!members) {
      members = new Map();
      byType.set(duesType, members);
    }

    const existing = members.get(userId);
    const amount = Number(row.total ?? 0);
    if (existing) {
      existing.total += amount;
    } else {
      members.set(userId, {
        userId,
        name: row.name ?? "Unknown",
        email: row.email,
        total: amount,
      });
    }
  }

  const result: Record<string, DuesTypeMember[]> = {};
  for (const [duesType, members] of byType) {
    result[duesType] = [...members.values()].sort((a, b) => a.name.localeCompare(b.name));
  }
  return result;
}
