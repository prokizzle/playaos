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
}));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { transaction: mocks.transaction } }));
vi.mock("./admin-bike-notifications", () => ({ nudgeBikeInterest: mocks.nudge, sendBikeBookingLink: mocks.booking }));

import { runAdminBikeOperation } from "./admin-bikes";

const rental = {
  id: "rental",
  memberId: "member",
  status: "reserved",
  waiverSignedAt: "2026-01-01",
  depositPaid: true,
  bikeId: "bike",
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
  it("locks both records before atomically checking out using the authenticated actor", async () => {
    mocks.lock.mockResolvedValueOnce([rental]).mockResolvedValueOnce([{ id: "bike", status: "available" }]);
    await runAdminBikeOperation("org", "admin", { action: "checkout", rentalId: "rental", bikeInventoryId: "bike" });
    expect(mocks.transaction).toHaveBeenCalledTimes(1);
    expect(mocks.lock).toHaveBeenCalledTimes(2);
    expect(mocks.set).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ status: "rented", currentRenterId: "member" }),
    );
    expect(mocks.set).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ status: "checked_out", checkedOutBy: "admin", bikeId: "bike" }),
    );
  });
  it.each([{ depositPaid: false }, { waiverSignedAt: null }, { status: "pending_payment" }])(
    "rejects unmet checkout preconditions before either write: %j",
    async (patch) => {
      mocks.lock.mockResolvedValueOnce([{ ...rental, ...patch }]).mockResolvedValueOnce([{ status: "available" }]);
      await expect(
        runAdminBikeOperation("org", "admin", { action: "checkout", rentalId: "rental", bikeInventoryId: "bike" }),
      ).rejects.toThrow();
      expect(mocks.set).not.toHaveBeenCalled();
    },
  );
  it("propagates second-write failure out of the transaction for rollback", async () => {
    mocks.lock.mockResolvedValueOnce([rental]).mockResolvedValueOnce([{ status: "available" }]);
    mocks.where.mockResolvedValueOnce([]).mockRejectedValueOnce(new Error("rental write failed"));
    await expect(
      runAdminBikeOperation("org", "admin", { action: "checkout", rentalId: "rental", bikeInventoryId: "bike" }),
    ).rejects.toThrow("rental write failed");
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
