import type { ReactNode } from "react";

import { shiftSignups, shifts, shiftTypes } from "@playa-os/db/schema";
import { PgDialect } from "drizzle-orm/pg-core";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { eventScopeFixture } from "@/__tests__/event-scope-fixture";
import type { RenderableEventScope } from "@/lib/request-event-scope";

/**
 * The status-card and needs-attention sections on the rendered scope (ADR-132). High-risk paths:
 * - upcoming shifts are the rendered event's (or the year's event-less ones), with no clock year;
 *   before this change the count had no scope at all;
 * - important dates and mandatory meetings use the same provenance rule as their member pages:
 *   A's rows or legacy rows of A's camp year, bound to the org and A, never event B's;
 * - the annual path binds the scope's year, never the server clock;
 * - dues and document reminders get the same scope;
 * - every join carries the org.
 */

interface Read {
  table: unknown;
  where: unknown;
  joins: Array<{ table: unknown; on: unknown }>;
}

const h = vi.hoisted(() => ({
  mockRequireOrgContext: vi.fn(),
  mockRequireAdminContext: vi.fn(),
  mockSelect: vi.fn(),
  mockImportantDates: vi.fn(),
  mockMeetings: vi.fn(),
  mockRsvps: vi.fn(),
  mockHasPaid: vi.fn(),
  mockDocs: vi.fn(),
  mockLogError: vi.fn(),
  reads: [] as Read[],
  shiftRows: [] as unknown[],
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: h.mockRequireOrgContext,
  requireAdminContext: h.mockRequireAdminContext,
}));
// The real shared meeting scope rule (playa-0i3qp.11.22); only the headcount query is stubbed.
vi.mock("@playa-os/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@playa-os/db")>()),
  getEventDailyHeadcount: vi.fn(),
}));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: h.mockSelect,
    query: {
      importantDates: { findMany: h.mockImportantDates },
      meetings: { findMany: h.mockMeetings },
      meetingRsvps: { findMany: h.mockRsvps },
    },
  },
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: h.mockLogError }));
vi.mock("next/link", () => ({
  default: ({ children, href }: { children?: ReactNode; href: string }) => <a href={href}>{children}</a>,
}));
vi.mock("@playaos/ui-kit", () => ({
  cn: (...classes: unknown[]) => classes.filter(Boolean).join(" "),
  cardHover: "",
  staggerContainer: "",
  staggerItem: "",
  StatCard: ({ label, value }: { label: string; value: string }) => <p>{`${label}:${value}`}</p>,
  AlertTile: ({ title }: { title: string }) => <p>{title}</p>,
}));
vi.mock("../queries/dues", () => ({ hasPaidBaseDues: h.mockHasPaid }));
vi.mock("../queries/documents", () => ({ fetchRequiredAndSignedDocs: h.mockDocs }));

import { NeedsAttentionSection } from "./needs-attention-section";
import { StatusCardsSection } from "./status-cards-section";

const EVENT_A = eventScopeFixture({ id: "event-a", name: "Main Burn" }, 2026);
const ANNUAL: RenderableEventScope = { kind: "annual", year: 2026 };
const CLOCK = new Date("2031-06-01T12:00:00Z");

/** A select chain that records its table, joins and WHERE, and resolves the shift rows. */
function selectChain() {
  const read: Read = { table: undefined, where: undefined, joins: [] };
  const join = (table: unknown, on: unknown) => {
    read.joins.push({ table, on });
    return chain;
  };
  const chain = {
    from: vi.fn((table: unknown) => {
      read.table = table;
      h.reads.push(read);
      return chain;
    }),
    leftJoin: vi.fn(join),
    where: vi.fn((condition: unknown) => {
      read.where = condition;
      return chain;
    }),
    orderBy: vi.fn(() => Promise.resolve(h.shiftRows)),
  };
  return chain;
}

function render(condition: unknown) {
  if (!condition) throw new Error("query was never filtered");
  return new PgDialect().sqlToQuery(condition as Parameters<PgDialect["sqlToQuery"]>[0]);
}

function shiftRead(): Read {
  const read = h.reads.find((candidate) => candidate.table === shiftSignups);
  if (!read) throw new Error("shift signups were never read");
  return read;
}

function firstCallArg(mock: ReturnType<typeof vi.fn>) {
  const [call] = mock.mock.calls;
  if (!call) throw new Error("findMany was never called");
  return call[0] as { where: unknown; with?: { meetingDateOptions?: { where?: unknown } } };
}

beforeEach(() => {
  for (const mock of [
    h.mockRequireOrgContext,
    h.mockRequireAdminContext,
    h.mockSelect,
    h.mockImportantDates,
    h.mockMeetings,
    h.mockRsvps,
    h.mockHasPaid,
    h.mockDocs,
    h.mockLogError,
  ]) {
    mock.mockReset();
  }
  h.reads.length = 0;
  h.shiftRows = [];
  h.mockRequireOrgContext.mockResolvedValue({ orgId: "org-1", profileId: "member-1", role: "member" });
  h.mockSelect.mockImplementation(() => selectChain());
  h.mockImportantDates.mockResolvedValue([]);
  h.mockMeetings.mockResolvedValue([]);
  h.mockRsvps.mockResolvedValue([]);
  h.mockHasPaid.mockResolvedValue(true);
  h.mockDocs.mockResolvedValue({ required: [], signed: [] });
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe("StatusCardsSection", () => {
  it("counts only event A's upcoming shifts, with the shift and type joins on the org", async () => {
    // Arrange
    h.shiftRows = [{ shiftDate: "2099-08-25", isPublished: true, shiftTypeName: "Kitchen" }];

    // Act
    const html = renderToStaticMarkup(await StatusCardsSection({ scope: EVENT_A }));

    // Assert
    expect(html).toContain("Shifts:1");
    const read = shiftRead();
    const { sql, params } = render(read.where);
    expect(sql).toContain('"shift_signups"."user_id" = $');
    expect(sql).toContain('"shift_signups"."org_id" = $');
    expect(sql).toContain('"shifts"."is_published" = $');
    expect(sql).toContain('"shifts"."event_id" = $');
    expect(sql).not.toContain('"shifts"."year"');
    expect(params).toEqual(expect.arrayContaining(["member-1", "org-1", "event-a"]));
    expect(params).not.toContain(2026);

    const shiftJoin = read.joins.find((join) => join.table === shifts);
    const typeJoin = read.joins.find((join) => join.table === shiftTypes);
    expect(render(shiftJoin?.on).sql).toContain('"shifts"."org_id" = $');
    expect(render(typeJoin?.on).sql).toContain('"shift_types"."org_id" = $');
    expect(h.mockLogError).not.toHaveBeenCalled();
  });

  it("reads event A's important dates or A's legacy camp year, carrying A and the org, never B", async () => {
    // Act
    await StatusCardsSection({ scope: EVENT_A });

    // Assert
    const { sql, params } = render(firstCallArg(h.mockImportantDates).where);
    const flat = sql.replace(/\s+/g, " ");
    expect(flat).toContain('"important_dates"."is_visible" = $');
    expect(flat).toContain('"important_dates"."org_id" = $');
    expect(flat).toMatch(
      /"important_dates"\."event_id" = \$\d+ or \("important_dates"\."event_id" is null and exists/i,
    );
    expect(flat).toMatch(
      /lcy\.org_id = \$\d+ and lcy\.event_id = \$\d+ and lcy\.source_year = "important_dates"\."year"/i,
    );
    expect(params.filter((param) => param === "event-a")).toHaveLength(2);
    expect(params).toContain("org-1");
    expect(params).not.toContain("event-b");
    expect(params).not.toContain(2026);
  });

  it("binds the annual scope's year for shifts and important dates, not the clock's", async () => {
    // Arrange
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(CLOCK);

    // Act
    await StatusCardsSection({ scope: ANNUAL });

    // Assert
    const shiftsWhere = render(shiftRead().where);
    expect(shiftsWhere.sql).toContain('"shifts"."year" = $');
    expect(shiftsWhere.sql).toContain('"shifts"."event_id" is null');
    expect(shiftsWhere.params).toContain(2026);
    expect(shiftsWhere.params).not.toContain(2031);

    const dates = render(firstCallArg(h.mockImportantDates).where);
    expect(dates.sql).toContain('"important_dates"."event_id" is null');
    expect(dates.sql).toContain('"important_dates"."year" = $');
    expect(dates.sql).not.toContain("legacy_camp_year_details");
    expect(dates.params).toContain(2026);
    expect(dates.params).not.toContain(2031);
  });

  it.each<[string, RenderableEventScope]>([
    ["event", EVENT_A],
    ["annual", ANNUAL],
  ])("hands the %s scope to the dues and document reminders", async (_kind, scope) => {
    // Act
    await StatusCardsSection({ scope });

    // Assert
    expect(h.mockHasPaid).toHaveBeenCalledWith("member-1", "org-1", scope);
    expect(h.mockDocs).toHaveBeenCalledWith("member-1", "org-1", scope);
  });
});

describe("NeedsAttentionSection", () => {
  it("reads event A's mandatory meetings or A's legacy camp year, and date options on the org", async () => {
    // Act
    await NeedsAttentionSection({ scope: EVENT_A });

    // Assert
    const arg = firstCallArg(h.mockMeetings);
    const { sql, params } = render(arg.where);
    expect(sql).toContain('"meetings"."is_mandatory" = $');
    expect(sql).toContain('"meetings"."is_active" = $');
    expect(sql).toContain('"meetings"."org_id" = $');
    expect(sql).toMatch(/"meetings"\."event_id" = \$\d+ or \("meetings"\."event_id" is null and exists \(/);
    expect(params.filter((param) => param === "event-a")).toHaveLength(2);
    expect(params).not.toContain("event-b");
    expect(params).not.toContain(2026);

    const options = render(arg.with?.meetingDateOptions?.where);
    expect(options.sql).toContain('"meeting_date_options"."org_id" = $');
    expect(options.params).toEqual(["org-1"]);
  });

  it("binds the annual scope's year for mandatory meetings, not the clock's", async () => {
    // Arrange
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(CLOCK);

    // Act
    await NeedsAttentionSection({ scope: ANNUAL });

    // Assert
    const { sql, params } = render(firstCallArg(h.mockMeetings).where);
    expect(sql).toContain('("meetings"."event_id" is null and "meetings"."year" = $');
    expect(params).toContain(2026);
    expect(params).not.toContain(2031);
  });

  it("flags unpaid dues and unsigned documents for the rendered scope", async () => {
    // Arrange
    h.mockHasPaid.mockResolvedValue(false);
    h.mockDocs.mockResolvedValue({ required: [{ id: "doc-a", name: "Event A waiver" }], signed: [] });

    // Act
    const html = renderToStaticMarkup(await NeedsAttentionSection({ scope: EVENT_A }));

    // Assert
    expect(h.mockHasPaid).toHaveBeenCalledWith("member-1", "org-1", EVENT_A);
    expect(h.mockDocs).toHaveBeenCalledWith("member-1", "org-1", EVENT_A);
    expect(html).toContain("Needs attention");
    expect(html).toContain("Dues unpaid");
    expect(html).toContain("1 document needs signing");
    expect(h.mockLogError).not.toHaveBeenCalled();
  });
});
