import { beforeEach, describe, expect, it, vi } from "vitest";

const logError = vi.hoisted(() => vi.fn());
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError }));

import { EventReadOnlyError } from "@playa-os/portal-infra/errors";

import { logWizardDoneFailure } from "./wizard-done";

beforeEach(() => logError.mockReset());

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
