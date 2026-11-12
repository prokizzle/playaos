import { eventMemberDuesStatus, meetingDateOptions, meetings, shelters } from "@playa-os/db/schema";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { eventScopeFixture } from "@/__tests__/event-scope-fixture";
import type { RenderableEventScope } from "@/lib/request-event-scope";

/**
 * Dashboard reads on the rendered scope (ADR-132). High-risk paths:
 * - event A reads A's dues ledger, documents, meetings and shelter, never event B's, and binds no
 *   clock year;
 * - the annual path binds the scope's year with `event_id is null`, never the server clock;
 * - document signatures are read by the loaded document ids; on event A an event-less document
 *   counts as signed only through a signature for A, as event readiness reads it (playa-0i3qp.11.49);
 * - every read, join and provenance lookup carries the org.
 */

interface Read {
  table: unknown;
  where: unknown;
  joins: Array<{ table: unknown; on: unknown }>;
}

const h = vi.hoisted(() => ({
  mockSelect: vi.fn(),
  mockDocuments: vi.fn(),
  mockSignatures: vi.fn(),
  mockRsvps: vi.fn(),
  mockLogError: vi.fn(),
  mockAnnualDues: vi.fn(),
  reads: [] as Read[],
  rows: [] as unknown[],
  failSelect: false,
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: h.mockSelect,
    query: {
      documents: { findMany: h.mockDocuments },
      documentSignatures: { findMany: h.mockSignatures },
      meetingRsvps: { findMany: h.mockRsvps },
    },
  },
}));
vi.mock("@playa-os/db/queries", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@playa-os/db/queries")>()),
  getAnnualMemberDuesStatus: h.mockAnnualDues,
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: h.mockLogError }));

import { fetchRequiredAndSignedDocs } from "./documents";
import { hasPaidBaseDues } from "./dues";
import { fetchUpcomingMeetingRows } from "./meetings";
import { getCurrentShelterAssignment } from "./shelter";

const EVENT_A = eventScopeFixture({ id: "event-a", name: "Main Burn" }, 2026);
const ANNUAL: RenderableEventScope = { kind: "annual", year: 2026 };
const CLOCK = new Date("2031-06-01T12:00:00Z");

/** A select chain that records its table, joins and WHERE, and resolves `h.rows`. */
function selectChain() {
  const read: Read = { table: undefined, where: undefined, joins: [] };
  const rows = () => (h.failSelect ? Promise.reject(new Error("db down")) : Promise.resolve(h.rows));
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
    innerJoin: vi.fn(join),
    where: vi.fn((condition: unknown) => {
      read.where = condition;
      return chain;
    }),
    limit: vi.fn(rows),
  };
  return chain;
}

function render(condition: unknown) {
  if (!condition) throw new Error("query was never filtered");
  return new PgDialect().sqlToQuery(condition as Parameters<PgDialect["sqlToQuery"]>[0]);
}

function onlyRead(table: unknown): Read {
  const matches = h.reads.filter((read) => read.table === table);
  const [read] = matches;
  if (!read || matches.length !== 1) throw new Error(`expected one read, got ${matches.length}`);
  return read;
}

function joinOn(read: Read, table: unknown) {
  const join = read.joins.find((candidate) => candidate.table === table);
  if (!join) throw new Error("table was never joined");
  return render(join.on);
}

function findManyWhere(mock: ReturnType<typeof vi.fn>) {
  const [call] = mock.mock.calls;
  if (!call) throw new Error("findMany was never called");
  return render((call[0] as { where: unknown }).where);
}

beforeEach(() => {
  for (const mock of [h.mockSelect, h.mockDocuments, h.mockSignatures, h.mockRsvps, h.mockLogError, h.mockAnnualDues]) {
    mock.mockReset();
  }
  h.reads.length = 0;
  h.rows = [];
  h.failSelect = false;
  h.mockSelect.mockImplementation(() => selectChain());
  h.mockDocuments.mockResolvedValue([]);
  h.mockSignatures.mockResolvedValue([]);
  h.mockRsvps.mockResolvedValue([]);
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe("hasPaidBaseDues", () => {
  it("reads event A's dues ledger for this member and org, never the year view", async () => {
    // Arrange
    h.rows = [{ hasPaidBaseDues: true }];

    // Act
    const paid = await hasPaidBaseDues("member-1", "org-1", EVENT_A);

    // Assert
    expect(paid).toBe(true);
    const { sql, params } = render(onlyRead(eventMemberDuesStatus).where);
    expect(sql).toContain('"event_member_dues_status"."org_id" = $');
    expect(sql).toContain('"event_member_dues_status"."event_id" = $');
    expect(sql).toContain('"event_member_dues_status"."user_id" = $');
    expect(params).toEqual(["org-1", "event-a", "member-1"]);
    expect(h.mockAnnualDues).not.toHaveBeenCalled();
  });

  it("reads a member outside event A (no ledger row) as unpaid", async () => {
    // Act
    const paid = await hasPaidBaseDues("member-1", "org-1", EVENT_A);

    // Assert
    expect(paid).toBe(false);
  });

  it("reads the annual scope's year lines, not the clock's and not the view (playa-0i3qp.11.123)", async () => {
    // Arrange
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(CLOCK);
    h.mockAnnualDues.mockResolvedValue({ hasPaidBaseDues: true });

    // Act
    const paid = await hasPaidBaseDues("member-1", "org-1", ANNUAL);

    // Assert
    expect(paid).toBe(true);
    expect(h.mockAnnualDues).toHaveBeenCalledWith("org-1", "member-1", 2026);
    expect(h.reads).toHaveLength(0);
  });

  it("reads a member with no annual row as unpaid", async () => {
    // Arrange
    h.mockAnnualDues.mockResolvedValue(undefined);

    // Act + Assert
    expect(await hasPaidBaseDues("member-1", "org-1", ANNUAL)).toBe(false);
  });
});

describe("fetchRequiredAndSignedDocs", () => {
  it("loads event A's signable documents and, for an applicant or participant in A, the year's reusable ones, never B's", async () => {
    // Act
    await fetchRequiredAndSignedDocs("member-1", "org-1", EVENT_A);

    // Assert
    const { sql, params } = findManyWhere(h.mockDocuments);
    const flat = sql.replace(/\s+/g, " ");
    expect(flat).toContain('"documents"."document_type" in ($');
    expect(flat).toContain('"documents"."is_active" = $');
    expect(flat).toContain('"documents"."published_at" is not null');
    expect(flat).toContain('"documents"."org_id" = $');
    expect(flat).toMatch(
      /\("documents"\."event_id" = \$\d+ or \("documents"\."event_id" is null and "documents"\."year" = \$\d+ and \(exists \(select 1 from "applications" as gate_app where gate_app\.org_id = \$\d+ and gate_app\.event_id = \$\d+ and gate_app\.user_id = \$\d+\) or exists \(select 1 from "event_participations" as gate_part where gate_part\.org_id = \$\d+ and gate_part\.event_id = \$\d+ and gate_part\.profile_id = \$\d+ and gate_part\.status in \(\$\d+, \$\d+, \$\d+, \$\d+\)\)\)\)\)/,
    );
    expect(flat).not.toContain("legacy_camp_year_details");
    expect(params).toEqual(expect.arrayContaining(["required", "waiver", true, "org-1", "event-a", 2026, "member-1"]));
    expect(params).not.toContain("event-b");
  });

  it("binds the annual scope's year with event-less documents only, not the clock's", async () => {
    // Arrange
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(CLOCK);

    // Act
    await fetchRequiredAndSignedDocs("member-1", "org-1", ANNUAL);

    // Assert
    const { sql, params } = findManyWhere(h.mockDocuments);
    expect(sql).toContain('("documents"."event_id" is null and "documents"."year" = $');
    expect(sql).not.toContain("legacy_camp_year_details");
    expect(params).toContain(2026);
    expect(params).not.toContain(2031);
  });

  it("counts a signature on an event-less document for event A only when it is for A", async () => {
    // Arrange: doc-legacy is an unbackfilled required doc; doc-reused a reusable one re-signed for A.
    h.mockDocuments.mockResolvedValue([
      { id: "doc-a", name: "Event A waiver", eventId: "event-a" },
      { id: "doc-legacy", name: "Legacy required", eventId: null },
      { id: "doc-reused", name: "Reusable policy", eventId: null },
    ]);
    h.mockSignatures.mockResolvedValue([
      { documentId: "doc-a", eventId: "event-a" },
      { documentId: "doc-legacy", eventId: null },
      { documentId: "doc-reused", eventId: "event-a" },
    ]);

    // Act
    const result = await fetchRequiredAndSignedDocs("member-1", "org-1", EVENT_A);

    // Assert: the legacy signature does not count for A, as readiness reads it.
    expect(result.signed).toEqual([{ documentId: "doc-a" }, { documentId: "doc-reused" }]);
    expect(result.required.map((d) => d.id)).toEqual(["doc-a", "doc-legacy", "doc-reused"]);
    const { sql, params } = findManyWhere(h.mockSignatures);
    expect(sql).toContain('"document_signatures"."user_id" = $');
    expect(sql).toContain('"document_signatures"."org_id" = $');
    expect(sql).toContain('"document_signatures"."document_id" in ($');
    // The member's own signatures, or an embed signature on their application (playa-0i3qp.11.49).
    expect(params).toEqual(["member-1", "org-1", "member-1", "org-1", "doc-a", "doc-legacy", "doc-reused"]);
  });

  it("counts an event-less signature on the annual path", async () => {
    // Arrange
    h.mockDocuments.mockResolvedValue([{ id: "doc-annual", name: "Waiver", eventId: null }]);
    h.mockSignatures.mockResolvedValue([{ documentId: "doc-annual", eventId: null }]);

    // Act
    const result = await fetchRequiredAndSignedDocs("member-1", "org-1", ANNUAL);

    // Assert
    expect(result.signed).toEqual([{ documentId: "doc-annual" }]);
  });

  it("skips the signature read when the scope has no signable documents", async () => {
    // Act
    const result = await fetchRequiredAndSignedDocs("member-1", "org-1", EVENT_A);

    // Assert
    expect(result).toEqual({ required: [], signed: [] });
    expect(h.mockSignatures).not.toHaveBeenCalled();
  });
});

describe("fetchUpcomingMeetingRows", () => {
  it("reads event A's meetings or A's legacy camp year, carrying A and the org, never B", async () => {
    // Act
    await fetchUpcomingMeetingRows("org-1", EVENT_A);

    // Assert
    const read = onlyRead(meetings);
    const { sql, params } = render(read.where);
    expect(sql).toContain('"meetings"."is_active" = $');
    expect(sql).toContain('"meetings"."org_id" = $');
    expect(sql).toMatch(/"meetings"\."event_id" = \$\d+ or \("meetings"\."event_id" is null and exists \(/);
    expect(sql).toMatch(/lcy\.org_id = \$\d+ and lcy\.event_id = \$\d+ and lcy\.source_year = "meetings"\."year"/);
    expect(params.filter((param) => param === "event-a")).toHaveLength(2);
    expect(params).toContain("org-1");
    expect(params).not.toContain("event-b");
    expect(params).not.toContain(2026);
  });

  it("joins date options on the org as well as the meeting", async () => {
    // Act
    await fetchUpcomingMeetingRows("org-1", EVENT_A);

    // Assert
    const { sql, params } = joinOn(onlyRead(meetings), meetingDateOptions);
    expect(sql).toContain('"meetings"."id" = "meeting_date_options"."meeting_id"');
    expect(sql).toContain('"meeting_date_options"."org_id" = $');
    expect(params).toEqual(["org-1"]);
  });

  it("binds the annual scope's year with event-less meetings only, not the clock's", async () => {
    // Arrange
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(CLOCK);

    // Act
    await fetchUpcomingMeetingRows("org-1", ANNUAL);

    // Assert
    const { sql, params } = render(onlyRead(meetings).where);
    expect(sql).toContain('("meetings"."event_id" is null and "meetings"."year" = $');
    expect(params).toContain(2026);
    expect(params).not.toContain(2031);
  });
});

describe("getCurrentShelterAssignment", () => {
  it("finds the member's assignment on an event A shelter only, joined on the org", async () => {
    // Arrange
    h.rows = [{ id: "assignment-1", shelterYear: 2026 }];

    // Act
    const assignment = await getCurrentShelterAssignment("member-1", "org-1", EVENT_A);

    // Assert
    expect(assignment).toEqual({ id: "assignment-1", shelterYear: 2026 });
    const read = h.reads[0];
    if (!read) throw new Error("no shelter read");
    const { sql, params } = render(read.where);
    expect(sql).toContain('"shelter_assignments"."user_id" = $');
    expect(sql).toContain('"shelter_assignments"."org_id" = $');
    expect(sql).toContain('"shelters"."event_id" = $');
    expect(sql).not.toContain('"shelters"."year"');
    expect(params).toEqual(["member-1", "org-1", "event-a"]);
    const join = joinOn(read, shelters);
    expect(join.sql).toContain('"shelters"."org_id" = $');
    expect(join.params).toEqual(["org-1"]);
  });

  it("binds the annual scope's year with event-less shelters only, not the clock's", async () => {
    // Arrange
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(CLOCK);

    // Act
    await getCurrentShelterAssignment("member-1", "org-1", ANNUAL);

    // Assert
    const read = h.reads[0];
    if (!read) throw new Error("no shelter read");
    const { sql, params } = render(read.where);
    expect(sql).toContain('("shelters"."event_id" is null and "shelters"."year" = $');
    expect(params).toContain(2026);
    expect(params).not.toContain(2031);
  });

  it("logs and returns null when the read fails, so the dashboard still renders", async () => {
    // Arrange
    h.failSelect = true;

    // Act
    const assignment = await getCurrentShelterAssignment("member-1", "org-1", EVENT_A);

    // Assert
    expect(assignment).toBeNull();
    expect(h.mockLogError).toHaveBeenCalledWith(expect.any(Error), {
      action: "dashboard.shelterAssignment",
      userId: "member-1",
    });
  });
});
