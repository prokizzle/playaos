import { describe, expect, it } from "vitest";

import type { PaymentTransaction } from "./utils";
import {
  computeStats,
  computeTypeBreakdown,
  isCollectedTransaction,
  labelForDuesType,
  upsertTransaction,
} from "./utils";

describe("Payment Utilities", () => {
  describe("isCollectedTransaction", () => {
    it("returns true for succeeded status", () => {
      expect(isCollectedTransaction({ status: "succeeded" } as PaymentTransaction)).toBe(true);
    });

    it("returns false for other statuses", () => {
      expect(isCollectedTransaction({ status: "pending" } as PaymentTransaction)).toBe(false);
      expect(isCollectedTransaction({ status: "failed" } as PaymentTransaction)).toBe(false);
    });
  });

  describe("labelForDuesType", () => {
    it("formats dues types correctly", () => {
      expect(labelForDuesType("new_member")).toBe("new member");
      expect(labelForDuesType("returning_member_early")).toBe("returning member early");
    });

    it("handles null or missing values", () => {
      expect(labelForDuesType(null)).toBe("Other");
    });
  });

  describe("computeStats", () => {
    it("calculates total collected, transaction count, and unique members", () => {
      const transactions = [
        { id: "1", amount: 100, status: "succeeded", userId: "user_1", memberEmail: "a@b.com" },
        { id: "2", amount: 150, status: "succeeded", userId: "user_2", memberEmail: "c@d.com" },
        { id: "3", amount: 50, status: "pending", userId: "user_3", memberEmail: "e@f.com" },
        { id: "4", amount: 100, status: "succeeded", userId: "user_1", memberEmail: "a@b.com" },
      ] as PaymentTransaction[];

      const stats = computeStats(transactions);
      expect(stats.totalCollected).toBe(350);
      expect(stats.transactionCount).toBe(3);
      expect(stats.uniqueMembers).toBe(2);
    });

    it("falls back to memberEmail when userId is null (line 44 ?? right branch)", () => {
      const transactions = [
        { id: "1", amount: 100, status: "succeeded", userId: null, memberEmail: "a@b.com" },
      ] as PaymentTransaction[];

      const stats = computeStats(transactions);
      expect(stats.uniqueMembers).toBe(1);
    });

    it("skips member key when both userId and memberEmail are falsy (line 45 false branch)", () => {
      const transactions = [
        { id: "1", amount: 100, status: "succeeded", userId: null, memberEmail: "" },
      ] as PaymentTransaction[];

      const stats = computeStats(transactions);
      expect(stats.uniqueMembers).toBe(0);
    });
  });

  describe("computeTypeBreakdown", () => {
    it("merges initial breakdown with real-time transaction totals", () => {
      const initialBreakdown = [
        { duesType: "new_member", type: "New Member", count: 1, total: 100 },
        { duesType: "returning", type: "Returning", count: 0, total: 0 },
      ];

      const transactions = [
        { id: "1", amount: 100, status: "succeeded", duesType: "new_member" },
        { id: "2", amount: 200, status: "succeeded", duesType: "returning" },
        { id: "3", amount: 50, status: "pending", duesType: "returning" },
        { id: "4", amount: 50, status: "succeeded", duesType: null },
      ] as PaymentTransaction[];

      const breakdown = computeTypeBreakdown(transactions, initialBreakdown);

      expect(breakdown).toHaveLength(3); // new_member, returning, other

      const newMember = breakdown.find((b) => b.duesType === "new_member");
      expect(newMember?.count).toBe(1);
      expect(newMember?.total).toBe(100);

      const returning = breakdown.find((b) => b.duesType === "returning");
      expect(returning?.count).toBe(1);
      expect(returning?.total).toBe(200);

      const other = breakdown.find((b) => b.duesType === null);
      expect(other?.count).toBe(1);
      expect(other?.total).toBe(50);
    });

    it("falls back to zero when an initialBreakdown item has no matching transactions", () => {
      const initialBreakdown = [{ duesType: "rv_member", type: "RV Member", count: 0, total: 0 }];
      const transactions: PaymentTransaction[] = []; // no transactions at all

      const breakdown = computeTypeBreakdown(transactions, initialBreakdown);

      const rvItem = breakdown.find((b) => b.duesType === "rv_member");
      expect(rvItem?.count).toBe(0);
      expect(rvItem?.total).toBe(0);
    });

    it("maps null duesType in initialBreakdown to 'other' key and matches null transactions", () => {
      const initialBreakdown = [{ duesType: null, type: "Other", count: 0, total: 0 }];
      const transactions = [{ id: "1", amount: 75, status: "succeeded", duesType: null }] as PaymentTransaction[];

      const breakdown = computeTypeBreakdown(transactions, initialBreakdown);

      expect(breakdown).toHaveLength(1);
      expect(breakdown[0].duesType).toBeNull();
      expect(breakdown[0].count).toBe(1);
      expect(breakdown[0].total).toBe(75);
    });

    it("appends novel non-other transaction types with their actual duesType string", () => {
      const initialBreakdown: { duesType: string | null; type: string; count: number; total: number }[] = [];
      const transactions = [
        { id: "1", amount: 200, status: "succeeded", duesType: "lifetime" },
      ] as PaymentTransaction[];

      const breakdown = computeTypeBreakdown(transactions, initialBreakdown);

      expect(breakdown).toHaveLength(1);
      expect(breakdown[0].duesType).toBe("lifetime"); // not null — false branch of duesType === "other"
      expect(breakdown[0].count).toBe(1);
      expect(breakdown[0].total).toBe(200);
    });
  });

  describe("upsertTransaction", () => {
    it("adds a new transaction if it does not exist", () => {
      const transactions = [{ id: "1", amount: 100 }] as PaymentTransaction[];
      const newTx = { id: "2", amount: 200 } as PaymentTransaction;

      const result = upsertTransaction(transactions, newTx);
      expect(result).toHaveLength(2);
      expect(result[0].id).toBe("2");
      expect(result[1].id).toBe("1");
    });

    it("updates an existing transaction", () => {
      const transactions = [
        { id: "1", amount: 100, status: "pending" },
        { id: "2", amount: 200, status: "succeeded" },
      ] as PaymentTransaction[];
      const updatedTx = { id: "1", amount: 100, status: "succeeded" } as PaymentTransaction;

      const result = upsertTransaction(transactions, updatedTx);
      expect(result).toHaveLength(2);
      expect(result[0].status).toBe("succeeded");
      expect(result[1].id).toBe("2");
    });
  });
});
