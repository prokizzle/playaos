import { EventReadOnlyError, ForbiddenError, NotFoundError } from "@playa-os/portal-infra/errors/errors";
import { beforeEach, describe, expect, it } from "vitest";

import { createFakeTx } from "../__test-support__/fake-tx";
import { assertEventsWritable, assertEventWritable, type EventWritableExecutor } from "./event-writable";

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

  it("hides a draft from a caller who may not see drafts, as the same not found as an unknown id", async () => {
    fake.queue("select", "events", [{ status: "draft" }]);

    const error = await assertEventWritable(executor, ORG, EVENT, { hideDrafts: true }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(NotFoundError);
    expect((error as Error).message).toBe(`Event not found: ${EVENT}`);
    expect(fake.writes()).toHaveLength(0);
  });

  it.each(["published", "archived"])("leaves a %s event to the usual rule under hideDrafts", async (status) => {
    fake.queue("select", "events", [{ status }]);

    const outcome = await assertEventWritable(executor, ORG, EVENT, { hideDrafts: true }).catch((e: unknown) => e);

    if (status === "archived") expect(outcome).toBeInstanceOf(EventReadOnlyError);
    else expect(outcome).toBeUndefined();
  });

  it("lets an annual row (no event) be written without querying", async () => {
    await expect(assertEventWritable(executor, ORG, null)).resolves.toBeUndefined();
    expect(fake.queries).toHaveLength(0);
  });
});

describe("assertEventsWritable", () => {
  const OTHER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

  it("reads every event in one share-locked statement, ids deduplicated and sorted", async () => {
    // Arrange
    fake.queue("select", "events", [
      { id: EVENT, status: "published" },
      { id: OTHER, status: "draft" },
    ]);

    // Act
    await expect(assertEventsWritable(executor, ORG, [OTHER, null, EVENT, OTHER])).resolves.toBeUndefined();

    // Assert
    expect(fake.log).toEqual(["lock:events:share"]);
    expect(fake.queries).toHaveLength(1);
    expect(fake.queries[0]?.where?.params).toEqual([ORG, EVENT, OTHER]);
  });

  it("refuses when any event is archived, naming it", async () => {
    // Arrange
    fake.queue("select", "events", [
      { id: EVENT, status: "published" },
      { id: OTHER, status: "archived" },
    ]);

    // Act
    const error = await assertEventsWritable(executor, ORG, [EVENT, OTHER]).catch((e: unknown) => e);

    // Assert
    expect(error).toBeInstanceOf(EventReadOnlyError);
    expect((error as EventReadOnlyError).extra).toEqual({ eventId: OTHER, eventIds: [OTHER] });
  });

  it("names every archived event, the first by id as eventId (playa-0i3qp.11.2.39)", async () => {
    // Arrange
    fake.queue("select", "events", [
      { id: EVENT, status: "archived" },
      { id: OTHER, status: "archived" },
    ]);

    // Act
    const error = await assertEventsWritable(executor, ORG, [OTHER, EVENT]).catch((e: unknown) => e);

    // Assert
    expect((error as EventReadOnlyError).extra).toEqual({ eventId: EVENT, eventIds: [EVENT, OTHER] });
  });

  it("treats a missing or other-org event as not found", async () => {
    // Arrange
    fake.queue("select", "events", [{ id: EVENT, status: "published" }]);

    // Act + Assert
    await expect(assertEventsWritable(executor, ORG, [EVENT, OTHER])).rejects.toBeInstanceOf(NotFoundError);
  });

  it("queries nothing when every id is null", async () => {
    await expect(assertEventsWritable(executor, ORG, [null, null])).resolves.toBeUndefined();
    expect(fake.queries).toHaveLength(0);
  });
});
