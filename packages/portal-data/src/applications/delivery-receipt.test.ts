import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  claim: vi.fn(),
  prior: vi.fn(),
  update: vi.fn(),
  send: vi.fn(),
  remove: vi.fn(),
  removed: vi.fn(),
}));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    insert: () => ({ values: () => ({ onConflictDoNothing: () => ({ returning: mocks.claim }) }) }),
    select: () => ({ from: () => ({ where: mocks.prior }) }),
    update: () => ({ set: (value: unknown) => ({ where: () => mocks.update(value) }) }),
    delete: () => ({
      where: (filter: unknown) => {
        mocks.remove(filter);
        return Object.assign(Promise.resolve(), { returning: mocks.removed });
      },
    }),
  },
}));

import { PgDialect } from "drizzle-orm/pg-core";

import {
  DeliveryNotSent,
  DeliveryRecoveryRequired,
  deliverInvitationOnce,
  invitationOperationKey,
  releaseStuckInvitationDeliveries,
} from "./delivery-receipt";

const input = { orgId: "org", applicationId: "app", operationKey: "operation", send: mocks.send };
beforeEach(() => {
  vi.resetAllMocks();
  mocks.claim.mockResolvedValue([{ operationKey: "operation" }]);
  mocks.update.mockResolvedValue(undefined);
  mocks.send.mockResolvedValue({ success: true, id: "provider" });
});
describe("durable invitation receipts", () => {
  it("commits a pending claim before sending and records acceptance", async () => {
    await deliverInvitationOnce(input);
    expect(mocks.claim.mock.invocationCallOrder[0]).toBeLessThan(mocks.send.mock.invocationCallOrder[0]);
    expect(mocks.update).toHaveBeenCalledWith(
      expect.objectContaining({ status: "accepted", providerMessageId: "provider" }),
    );
  });
  it("does not resend an accepted delivery when the application transaction is retried", async () => {
    mocks.claim.mockResolvedValue([]);
    mocks.prior.mockResolvedValue([{ status: "accepted" }]);
    await deliverInvitationOnce(input);
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it.each(["pending", "uncertain"])("blocks blind retry of a %s delivery", async (status) => {
    mocks.claim.mockResolvedValue([]);
    mocks.prior.mockResolvedValue([{ status }]);
    await expect(deliverInvitationOnce(input)).rejects.toBeInstanceOf(DeliveryRecoveryRequired);
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("records uncertain after provider timeout and exposes recovery", async () => {
    mocks.send.mockRejectedValue(new Error("timeout"));
    await expect(deliverInvitationOnce(input)).rejects.toBeInstanceOf(DeliveryRecoveryRequired);
    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ status: "uncertain" }));
  });
  it("does not claim success when receipt persistence fails after provider acceptance", async () => {
    mocks.update.mockRejectedValue(new Error("db disconnected"));
    await expect(deliverInvitationOnce(input)).rejects.toBeInstanceOf(DeliveryRecoveryRequired);
    expect(mocks.send).toHaveBeenCalledTimes(1);
  });
  it("releases the claim when the provider definitely did not send", async () => {
    mocks.send.mockResolvedValue({ success: false, error: "Recipient address is suppressed", notSent: true });
    await expect(deliverInvitationOnce(input)).rejects.toBeInstanceOf(DeliveryNotSent);
    expect(mocks.remove).toHaveBeenCalledTimes(1);
    const query = new PgDialect().sqlToQuery(mocks.remove.mock.calls[0][0]);
    expect(query.params).toEqual(["operation", "org", "pending"]);
    expect(mocks.update).not.toHaveBeenCalled();
  });
  it("keeps an ambiguous provider failure as uncertain", async () => {
    mocks.send.mockResolvedValue({ success: false, error: "Gateway timeout" });
    await expect(deliverInvitationOnce(input)).rejects.toBeInstanceOf(DeliveryRecoveryRequired);
    expect(mocks.remove).not.toHaveBeenCalled();
    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ status: "uncertain" }));
  });
  it("admin recovery clears only this application's uncertain or abandoned claims", async () => {
    mocks.removed.mockResolvedValue([{ operationKey: "a" }, { operationKey: "b" }]);
    await expect(releaseStuckInvitationDeliveries("org", "app")).resolves.toBe(2);
    const query = new PgDialect().sqlToQuery(mocks.remove.mock.calls[0][0]);
    expect(query.sql).not.toContain("accepted");
    expect(query.params.slice(0, 4)).toEqual(["org", "app", "uncertain", "pending"]);
  });
  it("derives stable operation keys with distinct state/interviewer identities", () => {
    expect(invitationOperationKey(["org", "app", "version", "interviewer"])).toBe(
      invitationOperationKey(["org", "app", "version", "interviewer"]),
    );
    expect(invitationOperationKey(["org", "app", "version", "interviewer"])).not.toBe(
      invitationOperationKey(["other", "app", "version", "interviewer"]),
    );
  });
});
