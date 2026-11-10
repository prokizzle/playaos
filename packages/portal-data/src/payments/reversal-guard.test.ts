import { ConflictError } from "@playa-os/portal-infra/errors/errors";
import { describe, expect, it } from "vitest";

import { assertNotReversed, findPaymentReversal } from "./reversal-guard";

/** A tx whose reversal lookup returns `rows`; records whether the lookup ran. */
function txWithReversals(rows: { id: string }[]) {
  const calls: string[] = [];
  const tx = {
    select: () => {
      calls.push("select");
      return { from: () => ({ where: () => ({ limit: () => Promise.resolve(rows) }) }) };
    },
  };
  return { tx: tx as never, calls };
}

const original = { id: "payment-1", amount: "250.00", rawWebhookData: { id: "gb-1" } };
const messages = { reversalEntry: "is a reversal", alreadyReversed: "already reversed" };

describe("findPaymentReversal (playa-0i3qp.11.69)", () => {
  it.each([
    ["a negative amount", { ...original, amount: "-250.00" }],
    ["a void entry", { ...original, rawWebhookData: { void: true, original_payment_id: "payment-0" } }],
    ["a manual refund entry", { ...original, rawWebhookData: { refund: true, original_payment_id: "payment-0" } }],
  ])("names %s a reversal entry without a lookup", async (_label, payment) => {
    const { tx, calls } = txWithReversals([]);

    await expect(findPaymentReversal(tx, "org-1", payment)).resolves.toBe("reversal_entry");
    expect(calls).toEqual([]);
  });

  it("names a payment a void or manual refund points at already reversed", async () => {
    const { tx } = txWithReversals([{ id: "void-1" }]);

    await expect(findPaymentReversal(tx, "org-1", original)).resolves.toBe("already_reversed");
  });

  it("returns null for a payment nothing reversed", async () => {
    const { tx } = txWithReversals([]);

    await expect(findPaymentReversal(tx, "org-1", original)).resolves.toBeNull();
  });
});

describe("assertNotReversed", () => {
  it("throws the caller's message for each kind of reversal", async () => {
    await expect(
      assertNotReversed(txWithReversals([]).tx, "org-1", { ...original, amount: "-1.00" }, messages),
    ).rejects.toThrow(new ConflictError(messages.reversalEntry));
    await expect(
      assertNotReversed(txWithReversals([{ id: "void-1" }]).tx, "org-1", original, messages),
    ).rejects.toThrow(new ConflictError(messages.alreadyReversed));
  });

  it("passes a payment nothing reversed", async () => {
    await expect(assertNotReversed(txWithReversals([]).tx, "org-1", original, messages)).resolves.toBeUndefined();
  });
});
