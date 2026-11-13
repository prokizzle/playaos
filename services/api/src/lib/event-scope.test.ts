import { beforeEach, describe, expect, it, vi } from "vitest";

const portalData = vi.hoisted(() => ({
  resolveEventScope: vi.fn(),
  getEventCampYear: vi.fn(),
  MIN_EVENT_SCOPE_YEAR: 2000,
  MAX_EVENT_SCOPE_YEAR: 2100,
}));
/** No legacy camp-year mapping: an event's camp year is its start year. A test maps an event by overriding this. */
function startYearCampYear(_orgId: string, event: { startDate: string | null }) {
  return Promise.resolve(event.startDate ? Number(event.startDate.slice(0, 4)) : null);
}
beforeEach(() => {
  portalData.getEventCampYear.mockReset().mockImplementation(startYearCampYear);
});
vi.mock("@playa-os/portal-data/org/event-scope", () => portalData);
const activeYear = vi.hoisted(() => ({ getActiveYear: vi.fn() }));
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => activeYear);

import { EventReadOnlyError as DomainEventReadOnlyError } from "@playa-os/portal-infra/errors/errors";

import { HIDDEN_EVENT_CASES, resolveHiddenEventFixture } from "../routes/v1/__tests__/hidden-event-fixtures";
import { EventRequiredError, NotFoundError, ValidationError } from "./errors";
import {
  EventReadOnlyErrorSchema,
  EventRequiredErrorSchema,
  eventScopeBody,
  eventScopeQuery,
  resolveCallerOptionalEventIdentity,
  resolveCallerOptionalListScope,
  resolveCallerRequestEventScope,
  resolveCallerYearedEventScope,
  resolveEmbedYearedEventScope,
  resolveMemberYearedEventScope,
  resolveOptionalCallerEventScope,
  resolveOptionalEventIdentity,
  resolveOptionalEventScope,
  resolveOptionalEventStorageYear,
  resolvePaymentScope,
  resolvePaymentWriteScope,
  resolveRequestEventScope,
  resolveRequiredYearedEventScope,
  resolveYearedEventScope,
} from "./event-scope";

const EVENT_ID = "11111111-1111-4111-8111-111111111111";
const main = { id: EVENT_ID, name: "Main", slug: "main", status: "published", startDate: "2027-08-29", endDate: null };

describe("resolveRequestEventScope (ADR-132)", () => {
  beforeEach(() => portalData.resolveEventScope.mockReset());

  it("returns the event scope with only contract fields", async () => {
    portalData.resolveEventScope.mockResolvedValue({ status: "event", event: main });

    await expect(resolveRequestEventScope("org-1", { eventId: EVENT_ID })).resolves.toEqual({
      kind: "event",
      event: { id: EVENT_ID, name: "Main", slug: "main", startDate: "2027-08-29" },
    });
    expect(portalData.resolveEventScope).toHaveBeenCalledWith({ orgId: "org-1", year: undefined, eventId: EVENT_ID });
  });

  it("keeps a year with no event on the annual path", async () => {
    portalData.resolveEventScope.mockResolvedValue({ status: "annual", year: 2026 });

    await expect(resolveRequestEventScope("org-1", { year: 2026 })).resolves.toEqual({ kind: "annual", year: 2026 });
  });

  it("throws 409 EVENT_REQUIRED with the candidates for an ambiguous year", async () => {
    const regional = { ...main, id: "22222222-2222-4222-8222-222222222222", status: "draft" };
    portalData.resolveEventScope.mockResolvedValue({
      status: "event_required",
      year: 2027,
      candidates: [regional, main],
    });

    const error = await resolveRequestEventScope("org-1", { year: 2027 }).catch((err: unknown) => err);
    expect(error).toBeInstanceOf(EventRequiredError);
    expect(error).toMatchObject({ statusCode: 409, code: "EVENT_REQUIRED" });
    const details = (error as EventRequiredError).extra;
    expect(details).toEqual({
      year: 2027,
      candidates: [
        { id: regional.id, name: "Main", slug: "main", startDate: "2027-08-29", endDate: null },
        { id: EVENT_ID, name: "Main", slug: "main", startDate: "2027-08-29", endDate: null },
      ],
    });
    expect(
      EventRequiredErrorSchema.safeParse({ error: (error as Error).message, code: "EVENT_REQUIRED", details }).success,
    ).toBe(true);
  });

  it("rejects non-date candidate dates in the 409 schema", () => {
    const details = {
      year: 2027,
      candidates: [{ id: EVENT_ID, name: "Main", slug: "main", startDate: "not-a-date", endDate: "2027-13-01" }],
    };
    expect(EventRequiredErrorSchema.safeParse({ error: "x", code: "EVENT_REQUIRED", details }).success).toBe(false);
    const valid = {
      year: 2027,
      candidates: [{ id: EVENT_ID, name: "Main", slug: "main", startDate: "2027-08-29", endDate: null }],
    };
    expect(EventRequiredErrorSchema.safeParse({ error: "x", code: "EVENT_REQUIRED", details: valid }).success).toBe(
      true,
    );
  });

  it("maps unknown events to 404 and missing or contradictory scope to 400", async () => {
    portalData.resolveEventScope.mockResolvedValueOnce({ status: "event_not_found", eventId: EVENT_ID });
    await expect(resolveRequestEventScope("org-1", { eventId: EVENT_ID })).rejects.toBeInstanceOf(NotFoundError);

    portalData.resolveEventScope.mockResolvedValueOnce({ status: "year_mismatch", eventId: EVENT_ID, year: 2026 });
    await expect(resolveRequestEventScope("org-1", { eventId: EVENT_ID, year: 2026 })).rejects.toBeInstanceOf(
      ValidationError,
    );

    portalData.resolveEventScope.mockResolvedValueOnce({ status: "invalid_year", year: 99999 });
    await expect(resolveRequestEventScope("org-1", { year: 99999 })).rejects.toBeInstanceOf(ValidationError);

    portalData.resolveEventScope.mockResolvedValueOnce({ status: "scope_required" });
    await expect(resolveRequestEventScope("org-1", {})).rejects.toBeInstanceOf(ValidationError);
  });

  it("parses query strings into a year and a uuid eventId", () => {
    expect(eventScopeQuery.year.parse("2027")).toBe(2027);
    expect(eventScopeQuery.eventId.parse(EVENT_ID)).toBe(EVENT_ID);
    expect(eventScopeQuery.eventId.safeParse("not-a-uuid").success).toBe(false);
    expect(eventScopeQuery.year.safeParse("99999").success).toBe(false);
    expect(eventScopeQuery.year.safeParse("1999").success).toBe(false);
    expect(eventScopeBody.year.safeParse(2101).success).toBe(false);
  });
});

describe("resolvePaymentWriteScope (ADR-132)", () => {
  beforeEach(() => {
    portalData.resolveEventScope.mockReset();
    activeYear.getActiveYear.mockReset().mockResolvedValue({ year: 2030 });
  });

  it("labels a dated event with its start year without reading the camp year", async () => {
    portalData.resolveEventScope.mockResolvedValue({ status: "event", event: main });
    await expect(resolvePaymentWriteScope("org-1", { eventId: EVENT_ID })).resolves.toEqual({
      year: 2027,
      eventId: EVENT_ID,
    });
    expect(activeYear.getActiveYear).not.toHaveBeenCalled();
  });

  it("accepts an undated event by id alone, labelled with the active camp year", async () => {
    portalData.resolveEventScope.mockResolvedValue({ status: "event", event: { ...main, startDate: null } });
    await expect(resolvePaymentWriteScope("org-1", { eventId: EVENT_ID })).resolves.toEqual({
      year: 2030,
      eventId: EVENT_ID,
    });
  });

  it("is 400 for an undated event when no camp year is configured", async () => {
    portalData.resolveEventScope.mockResolvedValue({ status: "event", event: { ...main, startDate: null } });
    activeYear.getActiveYear.mockResolvedValue(null);
    await expect(resolvePaymentWriteScope("org-1", { eventId: EVENT_ID })).rejects.toBeInstanceOf(ValidationError);
  });

  it("is 404 for another org's event", async () => {
    portalData.resolveEventScope.mockResolvedValue({ status: "event_not_found", eventId: EVENT_ID });
    await expect(resolvePaymentWriteScope("org-1", { eventId: EVENT_ID })).rejects.toBeInstanceOf(NotFoundError);
  });

  describe("write access (playa-0i3qp.11.2.42)", () => {
    const archived = { ...main, status: "archived" };
    const archivedOther = { ...main, id: "22222222-2222-4222-8222-222222222222", status: "archived" };
    const writable = { ...main, id: "33333333-3333-4333-8333-333333333333" };
    const WRITE = { access: "write" } as const;

    it("keeps reconciliation open on an archived event by default", async () => {
      portalData.resolveEventScope.mockResolvedValue({ status: "event", event: archived });
      await expect(resolvePaymentWriteScope("org-1", { eventId: EVENT_ID })).resolves.toEqual({
        year: 2027,
        eventId: EVENT_ID,
      });
    });

    it("refuses an archived event by id", async () => {
      portalData.resolveEventScope.mockResolvedValue({ status: "event", event: archived });
      await expect(resolvePaymentWriteScope("org-1", { eventId: EVENT_ID }, WRITE)).rejects.toBeInstanceOf(
        DomainEventReadOnlyError,
      );
    });

    it("refuses a year whose events are all archived instead of asking for an eventId", async () => {
      portalData.resolveEventScope.mockResolvedValue({
        status: "event_required",
        year: 2027,
        candidates: [archived, archivedOther],
      });
      await expect(resolvePaymentWriteScope("org-1", { year: 2027 }, WRITE)).rejects.toBeInstanceOf(
        DomainEventReadOnlyError,
      );
    });

    it("lists only the writable events when a year mixes archived and writable ones", async () => {
      portalData.resolveEventScope.mockResolvedValue({
        status: "event_required",
        year: 2027,
        candidates: [archived, writable, archivedOther, { ...writable, id: "44444444-4444-4444-8444-444444444444" }],
      });

      const error = await resolvePaymentWriteScope("org-1", { year: 2027 }, WRITE).catch((err: unknown) => err);

      expect(error).toBeInstanceOf(EventRequiredError);
      const { candidates } = (error as EventRequiredError).extra as { candidates: { id: string }[] };
      expect(candidates.map((c) => c.id)).toEqual([writable.id, "44444444-4444-4444-8444-444444444444"]);
    });

    it("keeps the active-year label for an undated writable event", async () => {
      portalData.resolveEventScope.mockResolvedValue({ status: "event", event: { ...main, startDate: null } });
      await expect(resolvePaymentWriteScope("org-1", { eventId: EVENT_ID }, WRITE)).resolves.toEqual({
        year: 2030,
        eventId: EVENT_ID,
      });
    });
  });
});

describe("resolveRequiredYearedEventScope (ADR-132)", () => {
  beforeEach(() => portalData.resolveEventScope.mockReset());

  it("rejects a request with neither year nor eventId without resolving a default year", async () => {
    await expect(resolveRequiredYearedEventScope("org-1", {})).rejects.toBeInstanceOf(ValidationError);
    expect(portalData.resolveEventScope).not.toHaveBeenCalled();
  });

  it("resolves an explicit event with its start year", async () => {
    portalData.resolveEventScope.mockResolvedValue({ status: "event", event: main });
    await expect(resolveRequiredYearedEventScope("org-1", { eventId: EVENT_ID })).resolves.toMatchObject({
      kind: "event",
      year: 2027,
      event: { id: EVENT_ID },
    });
  });

  it("keeps a year with no event on the annual path", async () => {
    portalData.resolveEventScope.mockResolvedValue({ status: "annual", year: 2026 });
    await expect(resolveRequiredYearedEventScope("org-1", { year: 2026 })).resolves.toEqual({
      kind: "annual",
      year: 2026,
    });
  });
});

// Copilot 4490678906: a member embed must not disclose a draft (ADR-132 rule on public embeds,
// ADR-128 drafts are admin-only).
describe("resolveEmbedYearedEventScope", () => {
  const draft = { ...main, id: "22222222-2222-4222-8222-222222222222", name: "Secret", status: "draft" };
  const archived = { ...main, id: "44444444-4444-4444-8444-444444444444", status: "archived" };

  beforeEach(() => {
    portalData.resolveEventScope.mockReset();
    activeYear.getActiveYear.mockReset().mockResolvedValue({ year: 2027 });
  });

  it("lists only published candidates in the 409", async () => {
    const other = { ...main, id: "55555555-5555-4555-8555-555555555555" };
    portalData.resolveEventScope.mockResolvedValue({
      status: "event_required",
      year: 2027,
      candidates: [draft, main, other],
    });

    const error = await resolveEmbedYearedEventScope("org-1", {}).catch((err: unknown) => err);
    expect(error).toBeInstanceOf(EventRequiredError);
    const { candidates } = (error as EventRequiredError).extra as { candidates: { id: string }[] };
    expect(candidates.map((c) => c.id)).toEqual([EVENT_ID, other.id]);
    expect(JSON.stringify((error as EventRequiredError).extra)).not.toContain("Secret");
    expect((error as Error).message).not.toContain("more than one");
    expect(portalData.resolveEventScope).toHaveBeenCalledWith({ orgId: "org-1", year: 2027, eventId: undefined });
  });

  it("is 404 when no ambiguous candidate is published", async () => {
    portalData.resolveEventScope.mockResolvedValue({
      status: "event_required",
      year: 2027,
      candidates: [draft, archived],
    });
    await expect(resolveEmbedYearedEventScope("org-1", {})).rejects.toBeInstanceOf(NotFoundError);
  });

  it("is 404 for a draft matched by year or by eventId, without naming it", async () => {
    portalData.resolveEventScope.mockResolvedValue({ status: "event", event: draft });
    const byYear = await resolveEmbedYearedEventScope("org-1", { year: 2027 }).catch((err: unknown) => err);
    expect(byYear).toBeInstanceOf(NotFoundError);
    expect((byYear as Error).message).not.toContain(draft.id);
    await expect(resolveEmbedYearedEventScope("org-1", { eventId: draft.id })).rejects.toBeInstanceOf(NotFoundError);
  });

  it("is 404 for a year that disagrees with eventId, so a hidden event is not confirmed", async () => {
    portalData.resolveEventScope.mockResolvedValue({ status: "year_mismatch", eventId: draft.id, year: 2026 });
    await expect(resolveEmbedYearedEventScope("org-1", { eventId: draft.id, year: 2026 })).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  // Copilot 4490837413: a second lookup could see a draft created, or an event unpublished, after
  // the visibility check and leak it through an unfiltered EVENT_REQUIRED.
  it("resolves once and builds the scope and errors from that checked resolution", async () => {
    portalData.resolveEventScope
      .mockResolvedValueOnce({ status: "event", event: main })
      .mockResolvedValueOnce({ status: "event_required", year: 2027, candidates: [draft, main] });
    await expect(resolveEmbedYearedEventScope("org-1", {})).resolves.toMatchObject({
      kind: "event",
      event: { id: EVENT_ID },
      year: 2027,
    });
    expect(portalData.resolveEventScope).toHaveBeenCalledTimes(1);

    portalData.resolveEventScope
      .mockReset()
      .mockResolvedValue({ status: "event_required", year: 2027, candidates: [draft, main] });
    await resolveEmbedYearedEventScope("org-1", {}).catch(() => undefined);
    expect(portalData.resolveEventScope).toHaveBeenCalledTimes(1);
  });

  it("reads published and archived events", async () => {
    for (const event of [main, archived]) {
      portalData.resolveEventScope.mockResolvedValue({ status: "event", event });
      await expect(resolveEmbedYearedEventScope("org-1", {})).resolves.toMatchObject({
        kind: "event",
        event: { id: event.id },
        year: 2027,
      });
    }
  });

  it("keeps the annual path and the 400 for no configured year", async () => {
    portalData.resolveEventScope.mockResolvedValue({ status: "annual", year: 2027 });
    await expect(resolveEmbedYearedEventScope("org-1", {})).resolves.toEqual({ kind: "annual", year: 2027 });
    activeYear.getActiveYear.mockResolvedValue(null);
    await expect(resolveEmbedYearedEventScope("org-1", {})).rejects.toBeInstanceOf(ValidationError);
  });
});

describe("write access (ADR-128/132: archived events are read-only)", () => {
  const archived = { ...main, status: "archived" };
  const other = { ...main, id: "33333333-3333-4333-8333-333333333333", status: "published" };

  beforeEach(() => {
    portalData.resolveEventScope.mockReset().mockResolvedValue({ status: "event", event: archived });
    activeYear.getActiveYear.mockReset().mockResolvedValue({ year: 2027 });
  });

  it.each([
    ["resolveRequestEventScope", () => resolveRequestEventScope("org-1", { eventId: EVENT_ID }, { access: "write" })],
    ["resolveYearedEventScope", () => resolveYearedEventScope("org-1", { eventId: EVENT_ID }, { access: "write" })],
    ["resolveOptionalEventScope", () => resolveOptionalEventScope("org-1", { eventId: EVENT_ID }, { access: "write" })],
    [
      "resolveOptionalEventIdentity",
      () => resolveOptionalEventIdentity("org-1", { eventId: EVENT_ID }, { access: "write" }),
    ],
    [
      "resolveRequiredYearedEventScope",
      () => resolveRequiredYearedEventScope("org-1", { eventId: EVENT_ID }, { access: "write" }),
    ],
    [
      "resolveEmbedYearedEventScope",
      () => resolveEmbedYearedEventScope("org-1", { eventId: EVENT_ID }, { access: "write" }),
    ],
  ])("%s refuses an archived event as EVENT_READ_ONLY with its id", async (_name, call) => {
    // Act
    const error = await call().catch((err: unknown) => err);

    // Assert
    expect(error).toBeInstanceOf(DomainEventReadOnlyError);
    expect(error).toMatchObject({ code: "EVENT_READ_ONLY", extra: { eventId: EVENT_ID } });
  });

  it("reads an archived event by default", async () => {
    await expect(resolveRequestEventScope("org-1", { eventId: EVENT_ID })).resolves.toMatchObject({ kind: "event" });
    await expect(resolveEmbedYearedEventScope("org-1", { eventId: EVENT_ID })).resolves.toMatchObject({
      kind: "event",
    });
  });

  it("keeps reconciliation scopes readable for an archived event", async () => {
    await expect(resolvePaymentScope("org-1", { eventId: EVENT_ID })).resolves.toEqual({
      year: 2027,
      eventId: EVENT_ID,
    });
    await expect(resolvePaymentWriteScope("org-1", { eventId: EVENT_ID })).resolves.toEqual({
      year: 2027,
      eventId: EVENT_ID,
    });
  });

  it("lists only writable candidates in the 409", async () => {
    // Arrange
    portalData.resolveEventScope.mockResolvedValue({
      status: "event_required",
      year: 2027,
      candidates: [archived, other],
    });

    // Act
    const error = await resolveRequestEventScope("org-1", { year: 2027 }, { access: "write" }).catch(
      (err: unknown) => err,
    );

    // Assert
    expect(error).toBeInstanceOf(EventRequiredError);
    const { candidates } = (error as EventRequiredError).extra as { candidates: { id: string }[] };
    expect(candidates.map((c) => c.id)).toEqual([other.id]);
    expect((error as EventRequiredError).message).toBe("Year 2027 needs an eventId; specify one of the listed events");
  });

  it("is EVENT_READ_ONLY when every candidate is archived", async () => {
    // Arrange
    portalData.resolveEventScope.mockResolvedValue({
      status: "event_required",
      year: 2027,
      candidates: [archived, { ...other, status: "archived" }],
    });

    // Act + Assert
    await expect(resolveRequestEventScope("org-1", { year: 2027 }, { access: "write" })).rejects.toBeInstanceOf(
      DomainEventReadOnlyError,
    );
  });

  it("keeps a hidden draft 404 on embed writes, never read-only", async () => {
    portalData.resolveEventScope.mockResolvedValue({ status: "event", event: { ...main, status: "draft" } });

    await expect(
      resolveEmbedYearedEventScope("org-1", { eventId: EVENT_ID }, { access: "write" }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it("writes a published event", async () => {
    portalData.resolveEventScope.mockResolvedValue({ status: "event", event: main });

    await expect(resolveRequestEventScope("org-1", { eventId: EVENT_ID }, { access: "write" })).resolves.toMatchObject({
      kind: "event",
    });
  });

  it("documents the 403 body with an optional event id", () => {
    expect(EventReadOnlyErrorSchema.safeParse({ error: "x", code: "EVENT_READ_ONLY" }).success).toBe(true);
    expect(
      EventReadOnlyErrorSchema.safeParse({ error: "x", code: "EVENT_READ_ONLY", details: { eventId: EVENT_ID } })
        .success,
    ).toBe(true);
    expect(EventReadOnlyErrorSchema.safeParse({ error: "x", code: "FORBIDDEN" }).success).toBe(false);
  });
});

describe("an event's camp year (playa-0i3qp.11.107)", () => {
  /** Mapped to camp year 2026 by legacy provenance, starting in 2027. */
  const mapped = { ...main, startDate: "2027-08-29" };
  /** Mapped to camp year 2025 with no start date: an archived past year. */
  const undatedMapped = { ...main, startDate: null, status: "archived" };
  const WRITE = { access: "write" } as const;

  function mapTo(year: number) {
    portalData.getEventCampYear.mockResolvedValue(year);
  }

  beforeEach(() => {
    portalData.resolveEventScope.mockReset();
    activeYear.getActiveYear.mockReset().mockResolvedValue({ year: 2030 });
  });

  it("labels an eventId-only scope with the event's mapped year, not its start year", async () => {
    portalData.resolveEventScope.mockResolvedValue({ status: "event", event: mapped });
    mapTo(2026);
    await expect(resolveYearedEventScope("org-1", { eventId: EVENT_ID })).resolves.toMatchObject({
      kind: "event",
      year: 2026,
    });
    expect(portalData.getEventCampYear).toHaveBeenCalledWith("org-1", expect.objectContaining({ id: EVENT_ID }));
  });

  it("resolves an undated mapped event without a year instead of 400", async () => {
    portalData.resolveEventScope.mockResolvedValue({ status: "event", event: undatedMapped });
    mapTo(2025);
    await expect(resolveYearedEventScope("org-1", { eventId: EVENT_ID })).resolves.toMatchObject({ year: 2025 });
    await expect(resolveEmbedYearedEventScope("org-1", { eventId: EVENT_ID })).resolves.toMatchObject({ year: 2025 });
  });

  it("labels the configured active year's sole event with its mapped year, not the active year (#2487 review, playa-0i3qp.11.112)", async () => {
    // Active year 2027 finds the sole event, which starts in 2027 but is mapped to 2026.
    activeYear.getActiveYear.mockResolvedValue({ year: 2027 });
    portalData.resolveEventScope.mockResolvedValue({ status: "event", event: mapped });
    mapTo(2026);
    await expect(resolveYearedEventScope("org-1", {})).resolves.toMatchObject({ kind: "event", year: 2026 });
    await expect(resolveEmbedYearedEventScope("org-1", {})).resolves.toMatchObject({ kind: "event", year: 2026 });
    expect(portalData.resolveEventScope).toHaveBeenCalledWith(expect.objectContaining({ year: 2027 }));
  });

  it("keeps the configured active year for its sole undated, unmapped event", async () => {
    activeYear.getActiveYear.mockResolvedValue({ year: 2027 });
    portalData.resolveEventScope.mockResolvedValue({ status: "event", event: { ...main, startDate: null } });
    await expect(resolveYearedEventScope("org-1", {})).resolves.toMatchObject({ kind: "event", year: 2027 });
  });

  it("keeps an explicit year unchanged and does not read the mapping", async () => {
    portalData.resolveEventScope.mockResolvedValue({ status: "event", event: mapped });
    mapTo(2026);
    await expect(resolveYearedEventScope("org-1", { eventId: EVENT_ID, year: 2027 })).resolves.toMatchObject({
      year: 2027,
    });
    expect(portalData.getEventCampYear).not.toHaveBeenCalled();
  });

  it("still asks for a year when an undated event has no mapping", async () => {
    portalData.resolveEventScope.mockResolvedValue({ status: "event", event: { ...main, startDate: null } });
    await expect(resolveYearedEventScope("org-1", { eventId: EVENT_ID })).rejects.toMatchObject({
      message: "This event has no start date or camp year. Specify year to read it",
    });
  });

  it("labels the optional and identity scopes with the mapped year", async () => {
    portalData.resolveEventScope.mockResolvedValue({ status: "event", event: mapped });
    mapTo(2026);
    await expect(resolveOptionalEventScope("org-1", { eventId: EVENT_ID })).resolves.toEqual({
      eventId: EVENT_ID,
      year: 2026,
    });
    await expect(resolvePaymentScope("org-1", { eventId: EVENT_ID })).resolves.toEqual({
      eventId: EVENT_ID,
      year: 2026,
    });
  });

  describe("payment write scope (stamps money rows)", () => {
    it("labels a mapped event starting the next year with its mapped year", async () => {
      portalData.resolveEventScope.mockResolvedValue({ status: "event", event: mapped });
      mapTo(2026);
      await expect(resolvePaymentWriteScope("org-1", { eventId: EVENT_ID })).resolves.toEqual({
        year: 2026,
        eventId: EVENT_ID,
      });
      expect(activeYear.getActiveYear).not.toHaveBeenCalled();
    });

    it("labels an undated mapped event with its mapped year, not the configured one", async () => {
      portalData.resolveEventScope.mockResolvedValue({
        status: "event",
        event: { ...undatedMapped, status: "published" },
      });
      mapTo(2025);
      await expect(resolvePaymentWriteScope("org-1", { eventId: EVENT_ID })).resolves.toEqual({
        year: 2025,
        eventId: EVENT_ID,
      });
      expect(activeYear.getActiveYear).not.toHaveBeenCalled();
    });

    it("keeps reconciliation readable but refuses a write on an undated mapped archived event", async () => {
      portalData.resolveEventScope.mockResolvedValue({ status: "event", event: undatedMapped });
      mapTo(2025);
      await expect(resolvePaymentWriteScope("org-1", { eventId: EVENT_ID })).resolves.toEqual({
        year: 2025,
        eventId: EVENT_ID,
      });
      await expect(resolvePaymentWriteScope("org-1", { eventId: EVENT_ID }, WRITE)).rejects.toBeInstanceOf(
        DomainEventReadOnlyError,
      );
    });

    it("keeps an explicit year unchanged", async () => {
      portalData.resolveEventScope.mockResolvedValue({ status: "event", event: mapped });
      mapTo(2026);
      await expect(resolvePaymentWriteScope("org-1", { eventId: EVENT_ID, year: 2027 })).resolves.toEqual({
        year: 2027,
        eventId: EVENT_ID,
      });
    });
  });
});

// playa-0i3qp.11.126: member self-reads (bootstrap, gates, dashboard, mobile dashboard) hide drafts
// from non-admins. A draft beside the year's one published event must not turn their reads into 409.
describe("resolveMemberYearedEventScope (ADR-128 drafts are admin-only)", () => {
  const draft = { ...main, id: "22222222-2222-4222-8222-222222222222", name: "Secret", status: "draft" };
  const archived = { ...main, id: "33333333-3333-4333-8333-333333333333", name: "Past", status: "archived" };
  const other = { ...main, id: "44444444-4444-4444-8444-444444444444", name: "Regional" };
  const mainScope = { id: EVENT_ID, name: "Main", slug: "main", startDate: "2027-08-29" };

  beforeEach(() => {
    portalData.resolveEventScope.mockReset();
    activeYear.getActiveYear.mockReset().mockResolvedValue({ year: 2027 });
  });

  it("resolves the configured year's one published event when a draft sits beside it", async () => {
    portalData.resolveEventScope.mockResolvedValue({ status: "event_required", year: 2027, candidates: [draft, main] });

    await expect(resolveMemberYearedEventScope("org-1", {}, false)).resolves.toEqual({
      kind: "event",
      event: mainScope,
      year: 2027,
    });
    expect(portalData.resolveEventScope).toHaveBeenCalledWith({ orgId: "org-1", year: 2027, eventId: undefined });
  });

  it("reads a year whose only event is a draft as the annual year", async () => {
    portalData.resolveEventScope.mockResolvedValue({ status: "event", event: draft });

    await expect(resolveMemberYearedEventScope("org-1", { year: 2027 }, false)).resolves.toEqual({
      kind: "annual",
      year: 2027,
    });
  });

  it("is 409 listing no draft when several non-draft events remain", async () => {
    portalData.resolveEventScope.mockResolvedValue({
      status: "event_required",
      year: 2027,
      candidates: [draft, main, other],
    });

    const error = await resolveMemberYearedEventScope("org-1", { year: 2027 }, false).catch((err: unknown) => err);
    expect(error).toBeInstanceOf(EventRequiredError);
    const ids = (error as EventRequiredError).extra?.candidates as { id: string }[];
    expect(ids.map((candidate) => candidate.id)).toEqual([EVENT_ID, other.id]);
    expect((error as Error).message).not.toContain(draft.id);
  });

  it("is 404 for an explicit draft eventId", async () => {
    portalData.resolveEventScope.mockResolvedValue({ status: "event", event: draft });

    await expect(resolveMemberYearedEventScope("org-1", { eventId: draft.id }, false)).rejects.toBeInstanceOf(
      NotFoundError,
    );
    expect(activeYear.getActiveYear).not.toHaveBeenCalled();
  });

  it("is 404, not 400, for a draft eventId with a year that disagrees", async () => {
    portalData.resolveEventScope.mockResolvedValue({ status: "year_mismatch", eventId: draft.id, year: 2026 });

    await expect(
      resolveMemberYearedEventScope("org-1", { eventId: draft.id, year: 2026 }, false),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it("keeps an archived event readable by eventId", async () => {
    portalData.resolveEventScope.mockResolvedValue({ status: "event", event: archived });

    await expect(resolveMemberYearedEventScope("org-1", { eventId: archived.id }, false)).resolves.toMatchObject({
      kind: "event",
      event: { id: archived.id },
      year: 2027,
    });
  });

  it("leaves an active admin on the unfiltered resolution", async () => {
    portalData.resolveEventScope.mockResolvedValue({ status: "event", event: draft });

    await expect(resolveMemberYearedEventScope("org-1", { eventId: draft.id }, true)).resolves.toMatchObject({
      kind: "event",
      event: { id: draft.id },
    });
    portalData.resolveEventScope.mockResolvedValue({ status: "event_required", year: 2027, candidates: [draft, main] });
    await expect(resolveMemberYearedEventScope("org-1", {}, true)).rejects.toBeInstanceOf(EventRequiredError);
  });
});

describe("resolveCallerRequestEventScope (ADR-128 drafts are admin-only, playa-0i3qp.11.127)", () => {
  const draft = { ...main, id: "22222222-2222-4222-8222-222222222222", name: "Secret", status: "draft" };
  const archived = { ...main, id: "33333333-3333-4333-8333-333333333333", name: "Past", status: "archived" };
  const other = { ...main, id: "44444444-4444-4444-8444-444444444444", name: "Regional" };
  const mainScope = { id: EVENT_ID, name: "Main", slug: "main", startDate: "2027-08-29" };
  const unknownId = "55555555-5555-4555-8555-555555555555";

  beforeEach(() => portalData.resolveEventScope.mockReset());

  /** What a non-admin gets for an id: the error class and message, so hidden and unknown compare. */
  async function memberOutcome(eventId: string, access: "read" | "write", year?: number) {
    const error = await resolveCallerRequestEventScope("org-1", { eventId, year }, false, { access }).catch(
      (err: unknown) => err,
    );
    return { type: (error as Error).constructor.name, message: (error as Error).message.replace(eventId, "<id>") };
  }

  it.each(["read", "write"] as const)("answers a draft eventId exactly as an unknown one on %s", async (access) => {
    portalData.resolveEventScope.mockResolvedValueOnce({ status: "event", event: draft });
    const hidden = await memberOutcome(draft.id, access);
    portalData.resolveEventScope.mockResolvedValueOnce({ status: "event_not_found", eventId: unknownId });
    const unknown = await memberOutcome(unknownId, access);
    expect(hidden).toEqual(unknown);
    expect(hidden.type).toBe(NotFoundError.name);
  });

  it("is 404, not 400, for a draft eventId with a year that disagrees", async () => {
    portalData.resolveEventScope.mockResolvedValue({ status: "year_mismatch", eventId: draft.id, year: 2026 });
    expect(await memberOutcome(draft.id, "write", 2026)).toMatchObject({ type: NotFoundError.name });
  });

  it("leaves drafts out of a year-only request", async () => {
    portalData.resolveEventScope.mockResolvedValue({ status: "event_required", year: 2027, candidates: [draft, main] });
    await expect(resolveCallerRequestEventScope("org-1", { year: 2027 }, false)).resolves.toEqual({
      kind: "event",
      event: mainScope,
    });

    portalData.resolveEventScope.mockResolvedValue({ status: "event", event: draft });
    await expect(resolveCallerRequestEventScope("org-1", { year: 2027 }, false, { access: "write" })).resolves.toEqual({
      kind: "annual",
      year: 2027,
    });

    portalData.resolveEventScope.mockResolvedValue({
      status: "event_required",
      year: 2027,
      candidates: [draft, main, other],
    });
    const error = await resolveCallerRequestEventScope("org-1", { year: 2027 }, false).catch((err: unknown) => err);
    expect(error).toBeInstanceOf(EventRequiredError);
    expect(((error as EventRequiredError).extra?.candidates as { id: string }[] | undefined)?.map((c) => c.id)).toEqual(
      [EVENT_ID, other.id],
    );
  });

  it("still refuses a visible archived event on write with 403 EVENT_READ_ONLY", async () => {
    portalData.resolveEventScope.mockResolvedValue({ status: "event", event: archived });
    await expect(
      resolveCallerRequestEventScope("org-1", { eventId: archived.id }, false, { access: "write" }),
    ).rejects.toBeInstanceOf(DomainEventReadOnlyError);
    await expect(resolveCallerRequestEventScope("org-1", { eventId: archived.id }, false)).resolves.toMatchObject({
      kind: "event",
      event: { id: archived.id },
    });
  });

  it("leaves an active admin on the unfiltered resolution", async () => {
    portalData.resolveEventScope.mockResolvedValue({ status: "event", event: draft });
    await expect(
      resolveCallerRequestEventScope("org-1", { eventId: draft.id }, true, { access: "write" }),
    ).resolves.toMatchObject({ kind: "event", event: { id: draft.id } });
  });

  it("resolves an identity under the same rule, and neither param to {}", async () => {
    await expect(resolveCallerOptionalEventIdentity("org-1", {}, false)).resolves.toEqual({});
    expect(portalData.resolveEventScope).not.toHaveBeenCalled();
    portalData.resolveEventScope.mockResolvedValue({ status: "event", event: { ...main, startDate: null } });
    await expect(resolveCallerOptionalEventIdentity("org-1", { eventId: EVENT_ID }, false)).resolves.toEqual({
      eventId: EVENT_ID,
    });
    portalData.resolveEventScope.mockResolvedValue({ status: "event", event: draft });
    await expect(resolveCallerOptionalEventIdentity("org-1", { eventId: draft.id }, false)).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(resolveCallerOptionalEventIdentity("org-1", { eventId: draft.id }, true)).resolves.toEqual({
      eventId: draft.id,
    });
  });
});

describe("every caller resolver checks event visibility first (ADR-128, playa-0i3qp.11.127)", () => {
  type Params = { year?: number; eventId?: string };
  const resolvers: ReadonlyArray<readonly [string, (params: Params) => Promise<unknown>]> = [
    ["resolveCallerRequestEventScope", (p) => resolveCallerRequestEventScope("org-1", p, false)],
    [
      "resolveCallerRequestEventScope (write)",
      (p) => resolveCallerRequestEventScope("org-1", p, false, { access: "write" }),
    ],
    ["resolveCallerOptionalEventIdentity", (p) => resolveCallerOptionalEventIdentity("org-1", p, false)],
    ["resolveCallerOptionalListScope", (p) => resolveCallerOptionalListScope("org-1", p, false)],
    ["resolveCallerYearedEventScope", (p) => resolveCallerYearedEventScope("org-1", p, false)],
    ["resolveOptionalCallerEventScope", (p) => resolveOptionalCallerEventScope("org-1", p, false)],
    ["resolveMemberYearedEventScope", (p) => resolveMemberYearedEventScope("org-1", p, false)],
    [
      "resolveMemberYearedEventScope (write)",
      (p) => resolveMemberYearedEventScope("org-1", p, false, { access: "write" }),
    ],
    [
      "resolveOptionalEventStorageYear (seesDrafts: false)",
      (p) => resolveOptionalEventStorageYear("org-1", p, { seesDrafts: false }),
    ],
    // Only packing and the self profile pass this option, and only without an eventId; an eventId
    // still gets the visibility rule rather than resolving the draft.
    [
      "resolveOptionalEventStorageYear (hideDraftCandidates)",
      (p) => resolveOptionalEventStorageYear("org-1", p, { hideDraftCandidates: true }),
    ],
  ];

  beforeEach(() => {
    portalData.resolveEventScope.mockReset().mockImplementation(resolveHiddenEventFixture);
    activeYear.getActiveYear.mockResolvedValue({ year: 2026 });
  });

  it.each(resolvers)(
    "%s: a hidden draft, an unknown id, a mismatched year and an undated draft are one 404",
    async (_name, resolve) => {
      const messages: string[] = [];
      for (const [, params, sent] of HIDDEN_EVENT_CASES) {
        const error = await resolve(params).catch((err: unknown) => err);
        expect(error).toBeInstanceOf(NotFoundError);
        expect(error).toMatchObject({ statusCode: 404, code: "NOT_FOUND" });
        messages.push((error as NotFoundError).message.replaceAll(sent, "<eventId>"));
      }
      expect(new Set(messages)).toEqual(new Set(["Event not found: <eventId>"]));
    },
  );
});
