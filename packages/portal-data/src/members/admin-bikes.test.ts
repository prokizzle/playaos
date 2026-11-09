import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  transaction: vi.fn(),
  lock: vi.fn(),
  set: vi.fn(),
  where: vi.fn(),
  type: vi.fn(),
  insert: vi.fn(),
  nudge: vi.fn(),
  booking: vi.fn(),
  checkout: vi.fn(),
  orgLock: vi.fn(),
  assertEventWritable: vi.fn(),
}));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { transaction: mocks.transaction } }));
vi.mock("../bikes/writers", () => ({ checkoutBikeRental: mocks.checkout }));
vi.mock("../participation/org-lock", () => ({ lockOrgKeyShare: mocks.orgLock }));
vi.mock("../org/event-writable", () => ({ assertEventWritable: mocks.assertEventWritable }));
vi.mock("./admin-bike-notifications", () => ({ nudgeBikeInterest: mocks.nudge, sendBikeBookingLink: mocks.booking }));

import { runAdminBikeOperation } from "./admin-bikes";

const rental = {
  id: "rental",
  memberId: "member",
  status: "reserved",
  waiverSignedAt: "2026-01-01",
  depositPaid: true,
  bikeId: "bike",
  eventId: "event-1",
};
beforeEach(() => {
  vi.resetAllMocks();
  mocks.transaction.mockImplementation(async (fn) =>
    fn({
      select: () => ({ from: () => ({ where: () => ({ for: mocks.lock }) }) }),
      update: () => ({ set: mocks.set }),
      insert: () => ({ values: mocks.insert }),
      query: { bikeTypes: { findFirst: mocks.type } },
    }),
  );
  mocks.set.mockReturnValue({ where: mocks.where });
  mocks.where.mockResolvedValue([]);
});
describe("admin bike transactions", () => {
  it("delegates checkout to the one checkout writer, org-wide: v1 has no event context", async () => {
    await runAdminBikeOperation("org", "admin", { action: "checkout", rentalId: "rental", bikeInventoryId: "bike" });
    // scope null is intentional: the writer still refuses an archived event (bikes/writers.test.ts).
    expect(mocks.checkout).toHaveBeenCalledWith("org", {
      actorId: "admin",
      rentalId: "rental",
      bikeInventoryId: "bike",
      scope: null,
    });
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
  it("propagates the checkout writer's refusal", async () => {
    mocks.checkout.mockRejectedValueOnce(new Error("Event is archived"));
    await expect(
      runAdminBikeOperation("org", "admin", { action: "checkout", rentalId: "rental", bikeInventoryId: "bike" }),
    ).rejects.toThrow("Event is archived");
  });
  it("checks the rental's event before a status change, after the org", async () => {
    const order: string[] = [];
    mocks.orgLock.mockImplementation(async () => order.push("org"));
    mocks.lock.mockImplementation(async () => {
      order.push("rental");
      return [{ ...rental, status: "pending_payment" }];
    });
    mocks.assertEventWritable.mockImplementation(async () => order.push("event"));
    await runAdminBikeOperation("org", "admin", { action: "rental_status", rentalId: "rental", status: "cancelled" });
    expect(mocks.assertEventWritable).toHaveBeenCalledWith(expect.anything(), "org", "event-1", { lock: "update" });
    expect(order).toEqual(["org", "rental", "event"]);
    expect(mocks.set).toHaveBeenCalledWith(expect.objectContaining({ status: "cancelled" }));
  });
  it("holds the event FOR SHARE on a status change of a rental with no bike, which fires no window trigger", async () => {
    mocks.lock.mockResolvedValue([{ ...rental, bikeId: null, status: "pending_payment" }]);
    await runAdminBikeOperation("org", "admin", { action: "rental_status", rentalId: "rental", status: "cancelled" });
    expect(mocks.assertEventWritable).toHaveBeenCalledWith(expect.anything(), "org", "event-1", { lock: "share" });
  });
  it("refuses a status change, the move to cancelled included, on an archived event", async () => {
    mocks.lock.mockResolvedValue([{ ...rental, status: "pending_payment" }]);
    mocks.assertEventWritable.mockRejectedValueOnce(new Error("Event is archived"));
    await expect(
      runAdminBikeOperation("org", "admin", { action: "rental_status", rentalId: "rental", status: "cancelled" }),
    ).rejects.toThrow("Event is archived");
    expect(mocks.set).not.toHaveBeenCalled();
  });
  it.each([
    ["mark_paid", { action: "mark_paid", rentalId: "rental", confirmationNumber: "REF-1" }, "pending_payment"],
    ["return", { action: "return", rentalId: "rental", depositStatus: "refunded" }, "checked_out"],
  ] as const)("records a %s without the event check: reconciliation", async (_name, input, status) => {
    mocks.lock.mockResolvedValueOnce([{ ...rental, status }]).mockResolvedValueOnce([{ status: "rented" }]);
    await runAdminBikeOperation("org", "admin", input);
    expect(mocks.assertEventWritable).not.toHaveBeenCalled();
    expect(mocks.set).toHaveBeenCalled();
  });
  it("returns an assigned bike and records the deposit outcome", async () => {
    mocks.lock
      .mockResolvedValueOnce([{ ...rental, status: "checked_out" }])
      .mockResolvedValueOnce([{ status: "rented" }]);
    await runAdminBikeOperation("org", "admin", {
      action: "return",
      rentalId: "rental",
      depositStatus: "forfeited",
      damageNotes: "Bent wheel",
    });
    expect(mocks.set).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ status: "available", currentRenterId: null, notes: "Bent wheel" }),
    );
    expect(mocks.set).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        status: "returned",
        returnedTo: "admin",
        depositStatus: "forfeited",
        damageNotes: "Bent wheel",
      }),
    );
  });
  it("only accepts manual payment against a pending rental", async () => {
    mocks.lock.mockResolvedValue([{ ...rental, status: "pending_payment" }]);
    await runAdminBikeOperation("org", "admin", {
      action: "mark_paid",
      rentalId: "rental",
      confirmationNumber: " REF-1 ",
    });
    expect(mocks.set).toHaveBeenCalledWith(
      expect.objectContaining({ status: "reserved", depositPaid: true, paymentTransactionId: "manual:REF-1" }),
    );
    mocks.lock.mockResolvedValue([rental]);
    mocks.set.mockClear();
    await expect(
      runAdminBikeOperation("org", "admin", { action: "mark_paid", rentalId: "rental", confirmationNumber: "REF-1" }),
    ).rejects.toThrow("Pending bike rental");
    expect(mocks.set).not.toHaveBeenCalled();
  });
  it("refuses a bike type outside this organization", async () => {
    mocks.type.mockResolvedValue(undefined);
    await expect(
      runAdminBikeOperation("org", "admin", { action: "add", bikeId: "W1", typeId: "foreign" }),
    ).rejects.toThrow("Bike type not found");
    expect(mocks.insert).not.toHaveBeenCalled();
  });
});
