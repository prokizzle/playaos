import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  org: vi.fn(),
  profiles: vi.fn(),
  application: vi.fn(),
  writable: vi.fn(),
}));
vi.mock("../participation/org-lock", () => ({ lockOrgKeyShare: mocks.org }));
vi.mock("../shelters/profile-lock", () => ({ lockShelterProfiles: mocks.profiles }));
vi.mock("../applications/event-write-lock", () => ({ lockApplicationForEventWrite: mocks.application }));
vi.mock("../org/event-writable", () => ({ assertEventWritable: mocks.writable }));

import type { Tx } from "@playa-os/db";
import { ConflictError } from "@playa-os/portal-infra/errors";

import { lockSigner, lockSigningTarget } from "./signing-lock";

const tx = {} as Tx;
const APP_TARGET = { kind: "event_application", eventId: "event-a", applicationId: "app-a" } as const;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.application.mockResolvedValue({ eventId: "event-a", userId: "member" });
});

describe("lockSigner", () => {
  it("locks the org, then the signer's profile", async () => {
    await lockSigner(tx, "org", "member");
    expect(mocks.org).toHaveBeenCalledWith(tx, "org");
    expect(mocks.profiles).toHaveBeenCalledWith(tx, "org", ["member"]);
    expect(mocks.org.mock.invocationCallOrder[0]).toBeLessThan(mocks.profiles.mock.invocationCallOrder[0]);
  });
});

describe("lockSigningTarget", () => {
  it("locks the application before the event on the event-application path", async () => {
    await lockSigningTarget(tx, "org", "member", APP_TARGET);
    expect(mocks.application).toHaveBeenCalledWith(tx, "org", "app-a");
    expect(mocks.writable).toHaveBeenCalledWith(tx, "org", "event-a");
    expect(mocks.application.mock.invocationCallOrder[0]).toBeLessThan(mocks.writable.mock.invocationCallOrder[0]);
  });

  it.each([
    ["is gone", null],
    ["moved to another event", { eventId: "event-b", userId: "member" }],
    ["belongs to another member", { eventId: "event-a", userId: "other" }],
  ])("refuses with a conflict, before the event lock, when the application %s", async (_label, locked) => {
    mocks.application.mockResolvedValue(locked);
    await expect(lockSigningTarget(tx, "org", "member", APP_TARGET)).rejects.toBeInstanceOf(ConflictError);
    expect(mocks.writable).not.toHaveBeenCalled();
  });

  it("checks an event document's event without an application lock", async () => {
    await lockSigningTarget(tx, "org", "member", { kind: "event_document", eventId: "event-d" });
    expect(mocks.application).not.toHaveBeenCalled();
    expect(mocks.writable).toHaveBeenCalledWith(tx, "org", "event-d");
  });

  describe("event-participation path (playa-0i3qp.11.106)", () => {
    const PART_TARGET = { kind: "event_participation", eventId: "event-a", participationId: "ep-a" } as const;
    const participationTx = (rows: { id: string }[]) => {
      const forShare = vi.fn().mockResolvedValue(rows);
      const where = vi.fn(() => ({ for: forShare }));
      return { tx: { select: () => ({ from: () => ({ where }) }) } as unknown as Tx, where, forShare };
    };

    it("locks the participation FOR SHARE after the event, with no application lock", async () => {
      const locked = participationTx([{ id: "ep-a" }]);
      await lockSigningTarget(locked.tx, "org", "member", PART_TARGET);
      expect(mocks.application).not.toHaveBeenCalled();
      expect(mocks.writable).toHaveBeenCalledWith(locked.tx, "org", "event-a");
      expect(locked.forShare).toHaveBeenCalledWith("share");
      expect(mocks.writable.mock.invocationCallOrder[0]).toBeLessThan(locked.forShare.mock.invocationCallOrder[0]);
    });

    it("refuses with a conflict when the participation is gone, moved, or no longer member-visible", async () => {
      const locked = participationTx([]);
      await expect(lockSigningTarget(locked.tx, "org", "member", PART_TARGET)).rejects.toBeInstanceOf(ConflictError);
    });
  });

  it("passes no event for an annual signature", async () => {
    await lockSigningTarget(tx, "org", "member", { kind: "annual" });
    expect(mocks.application).not.toHaveBeenCalled();
    expect(mocks.writable).toHaveBeenCalledWith(tx, "org", null);
  });
});
