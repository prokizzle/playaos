import { beforeEach, describe, expect, it, vi } from "vitest";

const logError = vi.hoisted(() => vi.fn());
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError }));
const writeParticipation = vi.hoisted(() => vi.fn());
vi.mock("../participation/write", () => ({ writeParticipation }));

import { EventReadOnlyError } from "@playa-os/portal-infra/errors";

import { logWizardDoneFailure, writeShelterWizardDone } from "./wizard-done";

beforeEach(() => {
  logError.mockReset();
  writeParticipation.mockReset();
});

describe("logWizardDoneFailure", () => {
  it("does not log an archived event's refusal, which is expected (ADR-132)", () => {
    logWizardDoneFailure("action", { orgId: "org-1" })(new EventReadOnlyError("event-1"));
    expect(logError).not.toHaveBeenCalled();
  });

  it("logs any other failure with its action and context", () => {
    const error = new Error("connection dropped");
    logWizardDoneFailure("createOwnedShelter.wizardDone", { shelterId: "shelter-1" })(error);
    expect(logError).toHaveBeenCalledWith(error, {
      action: "createOwnedShelter.wizardDone",
      extra: { shelterId: "shelter-1" },
    });
  });
});

describe("writeShelterWizardDone (playa-0i3qp.11.5.5)", () => {
  const tx = {} as never;
  const target = { orgId: "org-1", profileId: "member-1", scope: { eventId: "event-1" } };

  it("writes the flag through the shared writer without creating a participation", async () => {
    writeParticipation.mockResolvedValue({ event: { status: "written" } });
    await writeShelterWizardDone(tx, target, "action", {});
    expect(writeParticipation).toHaveBeenCalledWith(tx, target, { shelterWizardDone: true }, { create: false });
    expect(logError).not.toHaveBeenCalled();
  });

  it("logs, under its action, a member with no participation in the event", async () => {
    writeParticipation.mockResolvedValue({ event: { status: "skipped", reason: "no_participation" } });
    await writeShelterWizardDone(tx, target, "createOwnedShelter.wizardDone", { shelterId: "shelter-1" });
    expect(logError).toHaveBeenCalledWith(expect.any(Error), {
      action: "createOwnedShelter.wizardDone",
      extra: { shelterId: "shelter-1", orgId: "org-1", profileId: "member-1", scope: { eventId: "event-1" } },
    });
  });
});
