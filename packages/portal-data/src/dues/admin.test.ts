import { duesCollections } from "@playa-os/db/schema";
import { ConflictError, EventReadOnlyError } from "@playa-os/portal-infra/errors/errors";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  order: [] as string[],
  org: vi.fn(),
  profiles: vi.fn(),
  writable: vi.fn(),
  writableMany: vi.fn(),
}));
vi.mock("../participation/org-lock", () => ({ lockOrgKeyShare: m.org }));
vi.mock("../shelters/profile-lock", async (importActual) => ({
  ...(await importActual<typeof import("../shelters/profile-lock")>()),
  lockShelterProfiles: m.profiles,
}));
vi.mock("../org/event-writable", () => ({ assertEventWritable: m.writable, assertEventsWritable: m.writableMany }));

import { ProfileIdSet } from "../shared/profile-id-set";
import { createDuesRecord, MISSING_DUES_COLLECTION, REFUND_THROUGH_REFUND_ACTION, updateDuesRecord } from "./admin";

type Collection = { eventId: string | null; campYear: number | null };

/** A client whose transaction records the collection lock and the insert in `m.order`. */
function client(collection: Collection | undefined) {
  const insertValues = vi.fn();
  const tx = {
    select: () => ({
      from: () => ({
        where: () => ({
          limit: () => ({
            for: (mode: string) => {
              m.order.push(`collection:${mode}`);
              return Promise.resolve(collection ? [collection] : []);
            },
          }),
        }),
      }),
    }),
    insert: () => ({
      values: (values: unknown) => {
        m.order.push("insert");
        insertValues(values);
        return { returning: () => Promise.resolve([{ id: "pay-1" }]) };
      },
    }),
  };
  const transaction = vi.fn((fn: (t: typeof tx) => unknown) => fn(tx));
  return { db: { transaction } as unknown as Parameters<typeof createDuesRecord>[0], insertValues };
}

const input = { userId: "user-1", amount: 100, duesCollectionId: "col-1" };

beforeEach(() => {
  m.order.length = 0;
  m.org.mockReset().mockImplementation(async () => m.order.push("org"));
  m.profiles.mockReset().mockImplementation(async (_tx, _org, ids: string[]) => {
    m.order.push(`profiles:${ids.join(",")}`);
    return new Set(ids);
  });
  m.writable.mockReset().mockImplementation(async (_tx, _org, eventId: string | null) => {
    m.order.push(`event:${eventId}`);
  });
  m.writableMany.mockReset().mockImplementation(async (_tx, _org, eventIds: (string | null)[]) => {
    m.order.push(`events:${eventIds.join(",")}`);
  });
});

describe("createDuesRecord (playa-0i3qp.11.2.46, ADR-132)", () => {
  it("locks org, profile, collection, then the collection's event, before the insert", async () => {
    const { db, insertValues } = client({ eventId: "ev-1", campYear: null });

    expect(await createDuesRecord(db, "org-1", input)).toEqual({ ok: true, paymentId: "pay-1" });

    expect(m.order).toEqual(["org", "profiles:user-1", "collection:key share", "event:ev-1", "insert"]);
    expect(insertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: "org-1",
        userId: "user-1",
        paymentStatus: "pending",
        duesCollectionId: "col-1",
      }),
    );
  });

  it("refuses a collection of an archived event and inserts nothing", async () => {
    const { db, insertValues } = client({ eventId: "ev-1", campYear: null });
    m.writable.mockRejectedValueOnce(new EventReadOnlyError("ev-1"));

    await expect(createDuesRecord(db, "org-1", input)).rejects.toMatchObject({
      code: "EVENT_READ_ONLY",
      extra: { eventId: "ev-1" },
    });
    expect(insertValues).not.toHaveBeenCalled();
  });

  it("checks an annual collection's null event, which is always writable", async () => {
    const { db } = client({ eventId: null, campYear: 2030 });

    expect(await createDuesRecord(db, "org-1", input, { year: 2030 })).toEqual({ ok: true, paymentId: "pay-1" });
    expect(m.writable).toHaveBeenCalledWith(expect.anything(), "org-1", null);
  });

  it("takes no collection or event lock for a record without a collection", async () => {
    const { db } = client(undefined);

    expect(await createDuesRecord(db, "org-1", { userId: "user-1", amount: 50 })).toEqual({
      ok: true,
      paymentId: "pay-1",
    });
    expect(m.order).toEqual(["org", "profiles:user-1", "insert"]);
    expect(m.writable).not.toHaveBeenCalled();
  });

  it("reports a member outside the organization and inserts nothing", async () => {
    const { db, insertValues } = client({ eventId: "ev-1", campYear: null });
    m.profiles.mockResolvedValueOnce(new Set());

    expect(await createDuesRecord(db, "org-1", input)).toEqual({ ok: false, reason: "member_not_found" });
    expect(insertValues).not.toHaveBeenCalled();
  });

  it("bills a member sent as an uppercase uuid; the lock returns Postgres' lowercase ids (playa-0i3qp.11.2.55)", async () => {
    const id = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
    const { db } = client({ eventId: "ev-1", campYear: null });
    m.profiles.mockResolvedValueOnce(new ProfileIdSet([id]));

    expect(await createDuesRecord(db, "org-1", { ...input, userId: id.toUpperCase() })).toEqual({
      ok: true,
      paymentId: "pay-1",
    });
  });

  it("reports a collection outside the organization as not found", async () => {
    const { db, insertValues } = client(undefined);

    expect(await createDuesRecord(db, "org-1", input, { year: 2030 })).toEqual({
      ok: false,
      reason: "collection_not_found",
    });
    expect(insertValues).not.toHaveBeenCalled();
  });

  it.each([
    [
      "an event scope, on another event's collection",
      { year: 2030, eventId: "ev-1" },
      { eventId: "ev-2", campYear: 2030 },
    ],
    ["an event scope, on an annual collection", { year: 2030, eventId: "ev-1" }, { eventId: null, campYear: 2030 }],
    ["an annual scope, on another year's collection", { year: 2030 }, { eventId: null, campYear: 2029 }],
    ["an annual scope, on an event's collection", { year: 2030 }, { eventId: "ev-1", campYear: 2030 }],
  ])("refuses %s before the event check", async (_label, scope, collection) => {
    const { db, insertValues } = client(collection);

    expect(await createDuesRecord(db, "org-1", input, scope)).toEqual({ ok: false, reason: "out_of_scope" });
    expect(m.writable).not.toHaveBeenCalled();
    expect(insertValues).not.toHaveBeenCalled();
  });

  it("accepts any collection of the organization when no scope is sent", async () => {
    const { db } = client({ eventId: "ev-1", campYear: 2030 });

    expect(await createDuesRecord(db, "org-1", input)).toEqual({ ok: true, paymentId: "pay-1" });
  });

  it("validates the amount before opening a transaction", async () => {
    const { db } = client(undefined);

    await expect(createDuesRecord(db, "org-1", { userId: "user-1", amount: -1 })).rejects.toThrow();
    expect((db as unknown as { transaction: ReturnType<typeof vi.fn> }).transaction).not.toHaveBeenCalled();
  });
});

interface PaymentRow {
  id: string;
  amount: string;
  paymentStatus: string | null;
  paymentMethod: string | null;
  duesCollectionId: string | null;
  rawWebhookData?: unknown;
}

/**
 * A client for `updateDuesRecord`: the payment and collection reads record their lock mode, the
 * reversal lookup (an unlocked read) records `reversal`, the line read records `lines`, and the
 * update records its values, all in `m.order`. `reversals` are the rows that lookup returns.
 */
function updateClient(
  payment: PaymentRow | undefined,
  collectionEventId: string | null | undefined,
  lineEventIds: (string | null)[],
  reversals: { id: string }[] = [],
) {
  const set = vi.fn();
  const locked = (label: string, rows: unknown[]) => ({
    limit: () => ({
      for: (mode: string) => {
        m.order.push(`${label}:${mode}`);
        return Promise.resolve(rows);
      },
    }),
  });
  /** The reversal lookup is the second read of `payments`, and the only unlocked one. */
  const reversalLookup = () => ({
    limit: () => {
      m.order.push("reversal");
      return Promise.resolve(reversals);
    },
  });
  let paymentReads = 0;
  const tx = {
    select: () => ({
      from: (table: unknown) => ({
        where: () => {
          if (table === duesCollections) {
            return locked("collection", collectionEventId === undefined ? [] : [{ eventId: collectionEventId }]);
          }
          paymentReads += 1;
          return paymentReads === 1 ? locked("payment", payment ? [payment] : []) : reversalLookup();
        },
      }),
    }),
    selectDistinct: () => ({
      from: () => ({
        where: () => {
          m.order.push("lines");
          return Promise.resolve(lineEventIds.map((eventId) => ({ eventId })));
        },
      }),
    }),
    update: () => ({
      set: (values: unknown) => {
        m.order.push("update");
        set(values);
        return { where: () => ({ returning: () => Promise.resolve([{ id: payment?.id ?? "pay-1" }]) }) };
      },
    }),
  };
  const transaction = vi.fn((fn: (t: typeof tx) => unknown) => fn(tx));
  return { db: { transaction } as unknown as Parameters<typeof updateDuesRecord>[0], set, transaction };
}

const row = (over: Partial<PaymentRow> = {}): PaymentRow => ({
  id: "pay-1",
  amount: "100.00",
  paymentStatus: "pending",
  paymentMethod: "cash",
  duesCollectionId: "col-1",
  ...over,
});

describe("updateDuesRecord (playa-0i3qp.11.2.47, ADR-132)", () => {
  it("locks the payment, its collection, then every event it reaches, before a billing edit", async () => {
    const { db, set } = updateClient(row(), "ev-1", ["ev-2", null]);

    expect(await updateDuesRecord(db, "org-1", "pay-1", { amount: 150 })).toEqual({ paymentId: "pay-1" });

    expect(m.order).toEqual(["payment:no key update", "collection:key share", "lines", "events:ev-1,ev-2,", "update"]);
    expect(set).toHaveBeenCalledWith({ amount: "150.00" });
  });

  it.each([
    ["a new amount", { amount: 150 }, row()],
    ["a status back to pending", { paymentStatus: "pending" }, row({ paymentStatus: "failed" })],
  ])("refuses %s on an archived event and writes nothing", async (_label, input, current) => {
    const { db, set } = updateClient(current, "ev-1", []);
    m.writableMany.mockRejectedValueOnce(new EventReadOnlyError("ev-1"));

    await expect(updateDuesRecord(db, "org-1", "pay-1", input)).rejects.toMatchObject({
      code: "EVENT_READ_ONLY",
      extra: { eventId: "ev-1" },
    });
    expect(set).not.toHaveBeenCalled();
  });

  it("refuses a billing edit when only one of its events is archived", async () => {
    // The collection's event is published; a dues line sits on an archived event.
    const { db, set } = updateClient(row(), "ev-published", ["ev-archived"]);
    m.writableMany.mockImplementationOnce(async (_tx, _org, eventIds: (string | null)[]) => {
      m.order.push(`events:${eventIds.join(",")}`);
      throw new EventReadOnlyError("ev-archived");
    });

    await expect(updateDuesRecord(db, "org-1", "pay-1", { amount: 150 })).rejects.toMatchObject({
      extra: { eventId: "ev-archived" },
    });
    expect(m.order).toContain("events:ev-published,ev-archived");
    expect(set).not.toHaveBeenCalled();
  });

  it("checks the events a payment reaches through its lines alone (no collection)", async () => {
    const { db } = updateClient(row({ duesCollectionId: null }), null, ["ev-1"]);

    await updateDuesRecord(db, "org-1", "pay-1", { amount: 150 });

    expect(m.order).toEqual(["payment:no key update", "lines", "events:ev-1", "update"]);
  });

  it.each([
    ["marking it succeeded", { paymentStatus: "succeeded" }, row()],
    ["marking it failed", { paymentStatus: "failed" }, row()],
    ["a new payment method", { paymentMethod: "venmo" }, row()],
  ])("lets reconciliation through without an event check: %s", async (_label, input, current) => {
    const { db, set } = updateClient(current, "ev-1", ["ev-1"]);

    expect(await updateDuesRecord(db, "org-1", "pay-1", input)).toEqual({ paymentId: "pay-1" });

    expect(m.writableMany).not.toHaveBeenCalled();
    // A status change also looks for a manual reversal of the payment (playa-0i3qp.11.78).
    const reversal = "paymentStatus" in input ? ["reversal"] : [];
    expect(m.order).toEqual(["payment:no key update", ...reversal, "update"]);
    expect(set).toHaveBeenCalledWith(input);
  });

  it("treats a field sent with its current value as no edit, so a retry passes on an archived event", async () => {
    const { db, set } = updateClient(row({ amount: "100.00", paymentStatus: "pending" }), "ev-1", []);
    m.writableMany.mockRejectedValue(new EventReadOnlyError("ev-1"));

    expect(await updateDuesRecord(db, "org-1", "pay-1", { amount: 100, paymentStatus: "pending" })).toEqual({
      paymentId: "pay-1",
    });

    expect(m.writableMany).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
  });

  it("compares amounts in cents, so a retry with float noise is no edit", async () => {
    const { db, set } = updateClient(row({ amount: "100.10" }), "ev-1", []);
    m.writableMany.mockRejectedValue(new EventReadOnlyError("ev-1"));

    expect(await updateDuesRecord(db, "org-1", "pay-1", { amount: 100.1000000001 })).toEqual({ paymentId: "pay-1" });

    expect(m.writableMany).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
  });

  it("rounds a half cent away from zero, as numeric(10,2) does: 1.005 against a stored 1.00 is an edit", async () => {
    const { db, set } = updateClient(row({ amount: "1.00" }), "ev-1", []);

    await updateDuesRecord(db, "org-1", "pay-1", { amount: 1.005 });

    expect(m.writableMany).toHaveBeenCalled();
    expect(set).toHaveBeenCalledWith({ amount: "1.01" });
  });

  it("treats 1.005 against a stored 1.01 as no edit, so it passes on an archived event", async () => {
    const { db, set } = updateClient(row({ amount: "1.01" }), "ev-1", []);
    m.writableMany.mockRejectedValue(new EventReadOnlyError("ev-1"));

    expect(await updateDuesRecord(db, "org-1", "pay-1", { amount: 1.005 })).toEqual({ paymentId: "pay-1" });

    expect(m.writableMany).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
  });

  it("refuses a billing edit when the payment's collection is missing, before the event check", async () => {
    const { db, set } = updateClient(row(), undefined, ["ev-1"]);

    await expect(updateDuesRecord(db, "org-1", "pay-1", { amount: 150 })).rejects.toThrow(
      new ConflictError(MISSING_DUES_COLLECTION),
    );

    expect(m.writableMany).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
  });

  it("lets reconciliation through when the payment's collection is missing", async () => {
    const { db, set } = updateClient(row(), undefined, ["ev-1"]);

    expect(await updateDuesRecord(db, "org-1", "pay-1", { paymentStatus: "succeeded" })).toEqual({
      paymentId: "pay-1",
    });

    expect(set).toHaveBeenCalledWith({ paymentStatus: "succeeded" });
  });

  it("still applies reconciliation fields when sent with an unchanged amount", async () => {
    const { db, set } = updateClient(row(), "ev-1", []);

    await updateDuesRecord(db, "org-1", "pay-1", { amount: 100, paymentStatus: "succeeded" });

    expect(m.writableMany).not.toHaveBeenCalled();
    expect(set).toHaveBeenCalledWith({ paymentStatus: "succeeded" });
  });

  it("reports a payment outside the organization as not found", async () => {
    const { db, set } = updateClient(undefined, null, []);

    await expect(updateDuesRecord(db, "org-1", "pay-1", { amount: 150 })).rejects.toThrow("Dues record not found");
    expect(set).not.toHaveBeenCalled();
  });

  it("validates the amount and the status before opening a transaction", async () => {
    const { db, transaction } = updateClient(row(), null, []);

    await expect(updateDuesRecord(db, "org-1", "pay-1", { amount: -1 })).rejects.toThrow();
    await expect(updateDuesRecord(db, "org-1", "pay-1", { paymentStatus: "waived" })).rejects.toThrow(
      "Invalid payment status",
    );
    expect(transaction).not.toHaveBeenCalled();
  });

  describe("payment status transitions (playa-0i3qp.11.2.52)", () => {
    it.each([
      ["refunded", "pending"],
      ["succeeded", "pending"],
      ["refunded", "succeeded"],
      ["failed", "succeeded"],
    ])("refuses %s → %s under the payment lock and writes nothing", async (from, to) => {
      const { db, set } = updateClient(row({ paymentStatus: from }), "ev-1", ["ev-1"]);

      await expect(updateDuesRecord(db, "org-1", "pay-1", { paymentStatus: to })).rejects.toMatchObject({
        name: "ContractError",
        message: expect.stringContaining(`Invalid payment status transition from '${from}' to '${to}'`),
      });

      // Checked against the locked row, before any event lock or write.
      expect(m.order).toEqual(["payment:no key update"]);
      expect(set).not.toHaveBeenCalled();
    });

    it.each([
      ["pending", "succeeded"],
      ["pending", "failed"],
      ["failed", "pending"],
    ])("allows %s → %s", async (from, to) => {
      const { db, set } = updateClient(row({ paymentStatus: from }), "ev-1", []);

      expect(await updateDuesRecord(db, "org-1", "pay-1", { paymentStatus: to })).toEqual({ paymentId: "pay-1" });
      expect(set).toHaveBeenCalledWith({ paymentStatus: to });
    });

    it("lets a terminal row be resent with its current status, which is no edit", async () => {
      const { db, set } = updateClient(row({ paymentStatus: "refunded" }), "ev-1", []);

      expect(
        await updateDuesRecord(db, "org-1", "pay-1", { paymentStatus: "refunded", paymentMethod: "check" }),
      ).toEqual({ paymentId: "pay-1" });
      expect(set).toHaveBeenCalledWith({ paymentMethod: "check" });
    });

    it("lets a row with no status take any valid status", async () => {
      const { db, set } = updateClient(row({ paymentStatus: null }), "ev-1", []);

      await updateDuesRecord(db, "org-1", "pay-1", { paymentStatus: "succeeded" });
      expect(set).toHaveBeenCalledWith({ paymentStatus: "succeeded" });
    });

    it("refuses to change a row whose stored status is not recognised", async () => {
      const { db, set } = updateClient(row({ paymentStatus: "completed" }), "ev-1", []);

      await expect(updateDuesRecord(db, "org-1", "pay-1", { paymentStatus: "succeeded" })).rejects.toMatchObject({
        name: "ContractError",
      });
      expect(set).not.toHaveBeenCalled();
    });

    it("leaves an edit without paymentStatus unchecked, even on a terminal row", async () => {
      const { db, set } = updateClient(row({ paymentStatus: "refunded" }), "ev-1", []);

      await updateDuesRecord(db, "org-1", "pay-1", { paymentMethod: "venmo" });
      expect(set).toHaveBeenCalledWith({ paymentMethod: "venmo" });
    });
  });

  describe("a move to refunded belongs to the refund path (playa-0i3qp.11.2.53)", () => {
    it.each([["succeeded"], ["pending"], ["failed"], [null]])(
      "refuses %s → refunded under the payment lock, before the transition table, and writes nothing",
      async (from) => {
        const { db, set } = updateClient(row({ paymentStatus: from }), "ev-1", ["ev-1"]);

        await expect(updateDuesRecord(db, "org-1", "pay-1", { paymentStatus: "refunded" })).rejects.toMatchObject({
          name: "ContractError",
          type: "precondition",
          message: expect.stringContaining(REFUND_THROUGH_REFUND_ACTION),
        });
        expect(REFUND_THROUGH_REFUND_ACTION).toMatch(/refund or link_refund action/);
        expect(m.order).toEqual(["payment:no key update"]);
        expect(set).not.toHaveBeenCalled();
      },
    );

    it("refuses the move even beside another field, writing neither", async () => {
      const { db, set } = updateClient(row({ paymentStatus: "succeeded" }), "ev-1", []);

      await expect(
        updateDuesRecord(db, "org-1", "pay-1", { paymentStatus: "refunded", paymentMethod: "check" }),
      ).rejects.toMatchObject({ message: expect.stringContaining(REFUND_THROUGH_REFUND_ACTION) });
      expect(set).not.toHaveBeenCalled();
    });
  });

  describe("manual reversals (playa-0i3qp.11.78)", () => {
    const voidRow = row({
      id: "void-1",
      amount: "-250.00",
      paymentStatus: "succeeded",
      paymentMethod: "void",
      rawWebhookData: { manual: true, void: true, original_payment_id: "pay-1" },
    });
    const refundRow = row({
      id: "refund-1",
      amount: "-250.00",
      paymentStatus: "succeeded",
      paymentMethod: "refund",
      rawWebhookData: { manual: true, refund: true, original_payment_id: "pay-1" },
    });

    it.each([
      ["void", voidRow],
      ["manual refund", refundRow],
    ])("refuses marking a %s entry refunded, before the reversal lookup", async (_label, entry) => {
      // playa-0i3qp.11.2.53: no dues edit marks anything refunded, so the reversal guard is not
      // reached for this move; it still guards any other status change.
      const { db, set } = updateClient(entry, "ev-1", ["ev-1"]);

      await expect(updateDuesRecord(db, "org-1", entry.id, { paymentStatus: "refunded" })).rejects.toMatchObject({
        name: "ContractError",
        message: expect.stringContaining(REFUND_THROUGH_REFUND_ACTION),
      });
      expect(m.order).toEqual(["payment:no key update"]);
      expect(set).not.toHaveBeenCalled();
    });

    it("lets a reversal entry be resent with its current status, which is no status change", async () => {
      const { db, set } = updateClient(voidRow, "ev-1", []);

      await updateDuesRecord(db, "org-1", "void-1", { paymentStatus: "succeeded", paymentMethod: "check" });
      expect(m.order).not.toContain("reversal");
      expect(set).toHaveBeenCalledWith({ paymentMethod: "check" });
    });
  });
});
