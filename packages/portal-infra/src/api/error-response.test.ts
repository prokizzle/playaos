import { PlanLimitError } from "@playa-os/db/plan-limit-error";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { LOCK_CONFLICT_MESSAGE } from "../db/errors";
import { ConflictError, EventReadOnlyError, NotFoundError, ValidationError } from "../errors/errors";
import { logError, logWarning } from "../errors/logger";
import { apiErrorFromThrown } from "./error-response";

vi.mock("../errors/logger", () => ({ logError: vi.fn(), logWarning: vi.fn() }));

const CTX = { action: "member/test", fallbackMessage: "Failed to save" };

async function answer(error: unknown) {
  const res = apiErrorFromThrown(error, CTX);
  return { status: res.status, body: (await res.json()) as { error: string } };
}

describe("apiErrorFromThrown (playa-0i3qp.11.2.38)", () => {
  beforeEach(() => {
    vi.mocked(logError).mockReset();
    vi.mocked(logWarning).mockReset();
  });

  it.each(["40P01", "40001"])("answers a wrapped %s with a retryable 409, a warning and no logError", async (code) => {
    const aborted = Object.assign(new Error("Failed query: update ..."), { cause: { code } });

    expect(await answer(aborted)).toEqual({ status: 409, body: { error: LOCK_CONFLICT_MESSAGE } });
    expect(logWarning).toHaveBeenCalledWith(expect.stringContaining("Lock conflict"), { action: "member/test" });
    expect(logError).not.toHaveBeenCalled();
  });

  it("answers a contract precondition with 400 and its field message", async () => {
    const contract = Object.assign(new Error("Contract violation (precondition): height required"), {
      name: "ContractError",
      type: "precondition",
    });

    const { status } = await answer(contract);

    expect(status).toBe(400);
    expect(logError).not.toHaveBeenCalled();
  });

  it.each([
    [new ConflictError("Already registered"), 409],
    [new NotFoundError("Shelter"), 404],
    [new EventReadOnlyError(), 403],
    [new ValidationError("Bad size"), 400],
  ])("answers %o with its status and message", async (error, status) => {
    expect(await answer(error)).toEqual({ status, body: { error: error.message } });
    expect(logError).not.toHaveBeenCalled();
  });

  it("answers the real PlanLimitError, which is not an ActionError, with 403 and its upgrade message", async () => {
    const limit = new PlanLimitError({ limitName: "members", currentCount: 25, maxAllowed: 25, planName: "Free" });

    expect(await answer(limit)).toEqual({ status: 403, body: { error: limit.message } });
    expect(limit.message).toContain("Upgrade your plan");
    expect(logError).not.toHaveBeenCalled();
  });

  it("logs an unexpected error and answers 500 with the fallback, never the raw message", async () => {
    const raw = new Error("relation shelters violates constraint for member@example.com");

    expect(await answer(raw)).toEqual({ status: 500, body: { error: "Failed to save" } });
    expect(logError).toHaveBeenCalledWith(raw, { action: "member/test" });
  });
});
