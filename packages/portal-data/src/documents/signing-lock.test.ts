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

  it("passes no event for an annual signature", async () => {
    await lockSigningTarget(tx, "org", "member", { kind: "annual" });
    expect(mocks.application).not.toHaveBeenCalled();
    expect(mocks.writable).toHaveBeenCalledWith(tx, "org", null);
  });
});
