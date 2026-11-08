import {
  EventReadOnlyError as DomainEventReadOnlyError,
  NotFoundError as DomainNotFoundError,
} from "@playa-os/portal-infra/errors/errors";
import { beforeEach, describe, expect, it, vi } from "vitest";

const writable = vi.hoisted(() => ({ assertEventWritable: vi.fn() }));
vi.mock("@playa-os/portal-data/org/event-writable", () => writable);

import { NotFoundError } from "./errors";
import { assertRowEventWritable } from "./event-writable";

const EVENT_ID = "11111111-1111-4111-8111-111111111111";
const executor = { select: vi.fn() } as unknown as Parameters<typeof assertRowEventWritable>[0];

describe("assertRowEventWritable (ADR-128/132)", () => {
  // Braces matter: a function returned from beforeEach runs as teardown, which would call the mock.
  beforeEach(() => {
    writable.assertEventWritable.mockReset().mockResolvedValue(undefined);
  });

  it("passes the executor, org and the row's event id through", async () => {
    await assertRowEventWritable(executor, "org-1", EVENT_ID);

    expect(writable.assertEventWritable).toHaveBeenCalledWith(executor, "org-1", EVENT_ID);
  });

  it("reports a missing or foreign event as the API's 404", async () => {
    writable.assertEventWritable.mockRejectedValue(new DomainNotFoundError("Event", EVENT_ID));

    const error = await assertRowEventWritable(executor, "org-1", EVENT_ID).catch((err: unknown) => err);

    expect(error).toBeInstanceOf(NotFoundError);
    expect(error).toMatchObject({ statusCode: 404, code: "NOT_FOUND" });
  });

  it("lets the read-only refusal through for errorHandler to map", async () => {
    const refusal = new DomainEventReadOnlyError(EVENT_ID);
    writable.assertEventWritable.mockRejectedValue(refusal);

    await expect(assertRowEventWritable(executor, "org-1", EVENT_ID)).rejects.toBe(refusal);
  });
});
