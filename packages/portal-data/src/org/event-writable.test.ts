import { EventReadOnlyError, ForbiddenError, NotFoundError } from "@playa-os/portal-infra/errors/errors";
import { beforeEach, describe, expect, it } from "vitest";

import { createFakeTx } from "../__test-support__/fake-tx";
import { assertEventWritable, type EventWritableExecutor } from "./event-writable";

const ORG = "11111111-1111-4111-8111-111111111111";
const EVENT = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

const fake = createFakeTx();
const executor = fake.tx as unknown as EventWritableExecutor;

beforeEach(() => fake.reset());

describe("assertEventWritable", () => {
  it.each(["published", "draft"])("lets a %s event be written, under an event share lock", async (status) => {
    fake.queue("select", "events", [{ status }]);

    await expect(assertEventWritable(executor, ORG, EVENT)).resolves.toBeUndefined();

    expect(fake.log).toEqual(["lock:events:share"]);
    const [query] = fake.queries;
    expect(query?.table).toBe("events");
    expect(query?.lock).toBe("share");
    expect(query?.where?.sql).toContain('"events"."org_id" = $');
    expect(query?.where?.sql).toContain('"events"."id" = $');
    expect(query?.where?.params).toEqual([ORG, EVENT]);
  });

  it("refuses an archived event as EventReadOnlyError", async () => {
    fake.queue("select", "events", [{ status: "archived" }]);

    const error = await assertEventWritable(executor, ORG, EVENT).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(EventReadOnlyError);
    expect(error).toBeInstanceOf(ForbiddenError);
    expect((error as EventReadOnlyError).code).toBe("EVENT_READ_ONLY");
    expect((error as EventReadOnlyError).extra).toEqual({ eventId: EVENT });
    expect(fake.writes()).toHaveLength(0);
  });

  it("treats a missing or other-org event as not found (the org filter excludes it)", async () => {
    fake.queue("select", "events", []);

    const error = await assertEventWritable(executor, ORG, EVENT).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(NotFoundError);
    expect((error as Error).message).toBe(`Event not found: ${EVENT}`);
    expect(fake.queries[0]?.where?.params).toEqual([ORG, EVENT]);
  });

  it("treats a malformed event id as not found without querying", async () => {
    await expect(assertEventWritable(executor, ORG, "not-a-uuid")).rejects.toBeInstanceOf(NotFoundError);
    expect(fake.queries).toHaveLength(0);
  });

  it("lets an annual row (no event) be written without querying", async () => {
    await expect(assertEventWritable(executor, ORG, null)).resolves.toBeUndefined();
    expect(fake.queries).toHaveLength(0);
  });
});
