import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * playa-0i3qp.11.4.8: gate input reads the caller's resolved scope. The event path reads the
 * event's own participation, waiver and admin-team rows; nothing derives a year from the active
 * camp year or the clock.
 */

type Cond = { op: string; c?: unknown; v?: unknown; p?: Cond[] };

const m = vi.hoisted(() => {
  const table = (name: string) =>
    new Proxy({} as Record<string, string>, {
      get: (_target, key) => (key === "__table" ? name : `${name}.${String(key)}`),
    });
  return {
    table,
    /** Rows a select returns, keyed by its FROM table and given its WHERE condition. */
    rows: (() => []) as (tableName: string, where: Cond) => unknown[],
    findFirst: {} as Record<string, (args: { where: Cond }) => unknown>,
    wheres: [] as { table: string; where: Cond }[],
    adminTeams: vi.fn(),
    adminTeamsExist: vi.fn(),
    capability: vi.fn(),
    getActiveYear: vi.fn(),
    annualDues: vi.fn(),
  };
});

vi.mock("@playa-os/db/schema", () =>
  Object.fromEntries(
    [
      "adminGoogleTokens",
      "campParticipationDetails",
      "documentSignatures",
      "documents",
      "duesPayments",
      "eventMemberDuesStatus",
      "eventParticipations",
      "interviewers",
      "memberCampYears",
      "memberDuesStatus",
      "payments",
      "profiles",
      "shelters",
    ].map((name) => [name, m.table(name)]),
  ),
);

// The real module builds drizzle tables, which the drizzle-orm mock below cannot.
const MEMBER_VISIBLE_PARTICIPATION_STATUSES = ["pending", "confirmed", "waitlisted", "legacy_unknown"] as const;
vi.mock("@playa-os/db/schema/event-participation", () => ({
  MEMBER_VISIBLE_PARTICIPATION_STATUSES: ["pending", "confirmed", "waitlisted", "legacy_unknown"],
}));

vi.mock("drizzle-orm", () => {
  const op =
    (name: string) =>
    (c: unknown, v?: unknown): Cond => ({ op: name, c, v });
  return {
    and: (...p: Cond[]): Cond => ({ op: "and", p: p.filter(Boolean) }),
    or: (...p: Cond[]): Cond => ({ op: "or", p: p.filter(Boolean) }),
    eq: op("eq"),
    ilike: op("ilike"),
    inArray: op("inArray"),
    isNotNull: op("isNotNull"),
    isNull: op("isNull"),
  };
});

vi.mock("@playa-os/db/client", () => {
  const select = () => {
    let from = "";
    const builder = {
      from: (t: { __table: string }) => {
        from = t.__table;
        return builder;
      },
      innerJoin: () => builder,
      where: (where: Cond) => {
        m.wheres.push({ table: from, where });
        const limit = async () => m.rows(from, where);
        return { limit, orderBy: () => ({ limit }) };
      },
    };
    return builder;
  };
  const query = new Proxy(
    {},
    {
      get: (_target, name: string) => ({
        findFirst: async (args: { where: Cond }) => {
          m.wheres.push({ table: name, where: args.where });
          return m.findFirst[name]?.(args);
        },
      }),
    },
  );
  return { dbAdmin: { select, query } };
});

vi.mock("@playa-os/db/queries", () => ({
  getAdminTeamNamesByProfile: m.adminTeams,
  adminTeamsExistInScope: m.adminTeamsExist,
  formatAdminTeamLabel: (names?: string[]) => names?.join(", ") ?? null,
  getAnnualMemberDuesStatus: m.annualDues,
}));
vi.mock("../members/event-requirement-status", () => ({
  loadEventCapabilityContext: m.capability,
  isEventCampLogisticsEnabled: () => true,
  isEventKitchenEnabled: () => true,
}));
vi.mock("../settings/camp-year-lifecycle-reads", () => ({ getActiveYear: m.getActiveYear }));
// The waiver join's owner predicate (own or embed signature) is unit-tested in event-signature.test.ts.
vi.mock("../documents/event-signature", () => ({ memberOwnsSignature: () => ({ op: "memberOwnsSignature" }) }));
// The shared gate document rule, as a condition tree: the event's documents, or the year's
// event-less ones when the row's member holds an application to the event ("applicant").
vi.mock("../documents/member-document-scope", () => ({
  eventRequiredDocumentSql: (
    doc: { eventId: string; year: string },
    rule: { eventId: string; year: number; profileId: string },
  ): Cond => ({
    op: "or",
    p: [
      { op: "eq", c: doc.eventId, v: rule.eventId },
      {
        op: "and",
        p: [
          { op: "isNull", c: doc.eventId },
          { op: "eq", c: doc.year, v: rule.year },
          { op: "eq", c: `applicant:${rule.eventId}`, v: rule.profileId },
        ],
      },
    ],
  }),
}));

import { fetchGateCheckInput } from "./server";

/** Every `eq(column, value)` pair in a condition tree. */
function eqs(cond: Cond | undefined): Record<string, unknown> {
  if (!cond) return {};
  if (cond.op === "eq") return { [String(cond.c)]: cond.v };
  return Object.assign({}, ...(cond.p ?? []).map(eqs));
}

/** Evaluate a condition tree against one joined row, keyed like `documents.eventId`. */
function matches(cond: Cond | undefined, row: Record<string, unknown>): boolean {
  if (!cond) return true;
  switch (cond.op) {
    case "and":
      return (cond.p ?? []).every((part) => matches(part, row));
    case "or":
      return (cond.p ?? []).some((part) => matches(part, row));
    case "eq":
      return row[String(cond.c)] === cond.v;
    case "isNull":
      return row[String(cond.c)] == null;
    case "isNotNull":
      return row[String(cond.c)] != null;
    default:
      return true;
  }
}

/**
 * A published, active waiver the member signed. The signature's event mirrors the document's, or,
 * for a reusable document signed through an event application, that application's event.
 */
function signedWaiver(
  id: string,
  eventId: string | null,
  year: number,
  signatureEventId = eventId,
  appliedTo: string[] = ["event-a"],
) {
  return {
    id,
    ...Object.fromEntries(appliedTo.map((applied) => [`applicant:${applied}`, SELF])),
    "documents.eventId": eventId,
    "documents.year": year,
    "documentSignatures.eventId": signatureEventId,
    "documentSignatures.userId": SELF,
    "documentSignatures.orgId": ORG,
    "documents.isActive": true,
    "documents.publishedAt": "2031-01-01T00:00:00Z",
    "documents.documentType": "waiver",
    "documents.orgId": ORG,
  };
}

function withSignedWaivers(...waivers: ReturnType<typeof signedWaiver>[]) {
  m.rows = (table, where) =>
    table === "documents" ? waivers.filter((w) => matches(where, w)).map((w) => ({ id: w.id })) : [];
}

function whereOn(table: string): Record<string, unknown> {
  const entry = m.wheres.find((w) => w.table === table);
  if (!entry) throw new Error(`no query on ${table}`);
  return eqs(entry.where);
}

const ORG = "org-1";
const SELF = "profile-1";
const YEAR = 2031;

beforeEach(() => {
  m.wheres = [];
  m.rows = () => [];
  m.findFirst = {};
  m.adminTeams.mockReset().mockResolvedValue(new Map());
  m.adminTeamsExist.mockReset().mockResolvedValue(true);
  m.capability.mockReset().mockResolvedValue({ event: null });
  m.getActiveYear.mockReset().mockResolvedValue({ year: 2099 });
  m.annualDues.mockReset().mockResolvedValue(null);
  vi.useRealTimers();
});

describe("fetchGateCheckInput in an event scope (playa-0i3qp.11.4.8)", () => {
  const scope = { kind: "event", eventId: "event-a", year: YEAR } as const;

  it("reads event A's participation dates and ignores a same-year event B participation", async () => {
    const participations: Record<string, { id: string; arrivalDate: string; departureDate: string }> = {
      "event-a": { id: "part-a", arrivalDate: `${YEAR}-08-24`, departureDate: `${YEAR}-09-01` },
      "event-b": { id: "part-b", arrivalDate: `${YEAR}-06-01`, departureDate: `${YEAR}-06-05` },
    };
    m.findFirst.eventParticipations = ({ where }) => participations[String(eqs(where)["eventParticipations.eventId"])];

    const input = await fetchGateCheckInput(SELF, ORG, scope);

    expect(input.arrivalDate).toBe(`${YEAR}-08-24`);
    expect(input.departureDate).toBe(`${YEAR}-09-01`);
    expect(m.wheres.some((w) => w.table === "memberCampYears")).toBe(false);
  });

  it.each(["declined", "cancelled"])("reads a %s participation as no attendance", async (status) => {
    const row = { id: "part-a", status, arrivalDate: `${YEAR}-08-24`, departureDate: `${YEAR}-09-01` };
    // Return the row only when the read's status filter admits it, as Postgres would.
    m.findFirst.eventParticipations = ({ where }) => {
      const statusIn = (where.p ?? []).find((c) => c.op === "inArray" && c.c === "eventParticipations.status");
      return !statusIn || (statusIn.v as string[]).includes(row.status) ? row : undefined;
    };

    const input = await fetchGateCheckInput(SELF, ORG, scope);

    expect(input.arrivalDate).toBeNull();
    expect(input.departureDate).toBeNull();
  });

  it("filters the event participation read to member-visible statuses", async () => {
    let statusIn: Cond | undefined;
    m.findFirst.eventParticipations = ({ where }) => {
      statusIn = (where.p ?? []).find((c) => c.op === "inArray" && c.c === "eventParticipations.status");
      return undefined;
    };

    await fetchGateCheckInput(SELF, ORG, scope);

    expect(statusIn?.v).toEqual([...MEMBER_VISIBLE_PARTICIPATION_STATUSES]);
  });

  it("does not count a same-year waiver signed for event B", async () => {
    // The member signed event B's waiver; event A's is still unsigned.
    withSignedWaivers(signedWaiver("waiver-b", "event-b", YEAR));

    expect((await fetchGateCheckInput(SELF, ORG, scope)).hasSignedWaiver).toBe(false);
  });

  it("counts event A's own signed waiver", async () => {
    withSignedWaivers(signedWaiver("waiver-a", "event-a", YEAR));

    expect((await fetchGateCheckInput(SELF, ORG, scope)).hasSignedWaiver).toBe(true);
  });

  it("does not count a legacy same-year waiver with no event (ADR-128: legacy until backfill)", async () => {
    // A legacy document has no event; its signature's event_id stays null.
    withSignedWaivers(signedWaiver("waiver-legacy", null, YEAR));

    expect((await fetchGateCheckInput(SELF, ORG, scope)).hasSignedWaiver).toBe(false);
  });

  it("does not count a reusable waiver signed for same-year event B", async () => {
    withSignedWaivers(signedWaiver("waiver-reusable", null, YEAR, "event-b"));

    expect((await fetchGateCheckInput(SELF, ORG, scope)).hasSignedWaiver).toBe(false);
  });

  it("counts a reusable waiver of the scope year signed for event A", async () => {
    withSignedWaivers(signedWaiver("waiver-reusable", null, YEAR, "event-a"));

    expect((await fetchGateCheckInput(SELF, ORG, scope)).hasSignedWaiver).toBe(true);
  });

  it("reads reusable waivers of the scope year only (playa-0i3qp.11.101)", async () => {
    withSignedWaivers(signedWaiver("waiver-reusable", null, YEAR - 3, "event-a"));

    const input = await fetchGateCheckInput(SELF, ORG, scope);
    expect(input.hasSignedWaiver).toBe(false);
    // Another year's event-less waiver does not make the gate apply either.
    expect(input.waiverApplicable).toBe(false);
  });

  it("applies the waiver gate when event A has its own published waiver", async () => {
    withSignedWaivers(signedWaiver("waiver-a", "event-a", YEAR, null, []));

    const input = await fetchGateCheckInput(SELF, ORG, scope);
    expect(input.waiverApplicable).toBe(true);
    expect(input.hasSignedWaiver).toBe(false);
  });

  it("does not block a participant with no application on the year's reusable waiver", async () => {
    withSignedWaivers(signedWaiver("waiver-reusable", null, YEAR, null, []));

    expect((await fetchGateCheckInput(SELF, ORG, scope)).waiverApplicable).toBe(false);
  });

  it("reads a paid participant's base dues from the event's dues status (playa-0i3qp.11.3.6)", async () => {
    m.rows = (table, where) =>
      table === "eventMemberDuesStatus" && eqs(where)["eventMemberDuesStatus.eventId"] === "event-a"
        ? [{ hasPaidBaseDues: true }]
        : [];

    const input = await fetchGateCheckInput(SELF, ORG, scope);

    expect(input.hasPaidBaseDues).toBe(true);
    const duesRead = m.wheres.find((w) => w.table === "eventMemberDuesStatus");
    expect(eqs(duesRead?.where)).toMatchObject({
      "eventMemberDuesStatus.orgId": ORG,
      "eventMemberDuesStatus.eventId": "event-a",
      "eventMemberDuesStatus.userId": SELF,
    });
    expect(m.wheres.some((w) => w.table === "memberDuesStatus")).toBe(false);
  });

  it("reads an event participant with no dues row as unpaid", async () => {
    expect((await fetchGateCheckInput(SELF, ORG, scope)).hasPaidBaseDues).toBe(false);
  });

  it("reads the event's admin teams, never the year's (playa-0i3qp.11.2.66)", async () => {
    await fetchGateCheckInput(SELF, ORG, scope);

    expect(m.adminTeams).toHaveBeenCalledWith(ORG, { kind: "event", eventId: "event-a" }, [SELF]);
    expect(m.getActiveYear).not.toHaveBeenCalled();
  });

  it("does not ask an admin for a team when the event has none, as the bulk read (playa-0i3qp.11.101)", async () => {
    m.rows = (table) => (table === "profiles" ? [{ role: "admin" }] : []);
    m.adminTeamsExist.mockResolvedValue(false);

    const input = await fetchGateCheckInput(SELF, ORG, scope);

    expect(m.adminTeamsExist).toHaveBeenCalledWith(ORG, { kind: "event", eventId: "event-a" });
    expect(input.adminTeamsApplicable).toBe(false);
  });

  it("still asks an admin for a team the event has", async () => {
    m.rows = (table) => (table === "profiles" ? [{ role: "admin" }] : []);

    const input = await fetchGateCheckInput(SELF, ORG, scope);

    expect(input.adminTeamsApplicable).toBe(true);
  });

  it("skips the team-existence read for a non-admin", async () => {
    await fetchGateCheckInput(SELF, ORG, scope);
    expect(m.adminTeamsExist).not.toHaveBeenCalled();
  });
});

describe("fetchGateCheckInput in an annual scope (playa-0i3qp.11.4.8)", () => {
  const scope = { kind: "annual", year: 2026 } as const;

  it("reads the scope year's rows with the clock in another year", async () => {
    vi.useFakeTimers({ now: new Date("2027-03-01T12:00:00Z") });

    await fetchGateCheckInput(SELF, ORG, scope);

    expect(whereOn("memberCampYears")).toMatchObject({ "memberCampYears.year": 2026 });
    expect(m.annualDues).toHaveBeenCalledWith(ORG, SELF, 2026);
    expect(m.wheres.some((w) => w.table === "memberDuesStatus")).toBe(false);
    expect(whereOn("documents")).toMatchObject({ "documents.year": 2026 });
    expect(whereOn("shelters")).toMatchObject({ "shelters.year": 2026 });
    expect(m.adminTeams).toHaveBeenCalledWith(ORG, { kind: "annual", year: 2026 }, [SELF]);
    expect(m.getActiveYear).not.toHaveBeenCalled();
  });

  it("reads the scope year's annual dues lines, not the active-year view (playa-0i3qp.11.123)", async () => {
    // member_dues_status pins the latest active year; a past annual year has no row there.
    m.annualDues.mockResolvedValue({ hasPaidBaseDues: true });
    expect((await fetchGateCheckInput(SELF, ORG, scope)).hasPaidBaseDues).toBe(true);

    m.annualDues.mockResolvedValue(null);
    expect((await fetchGateCheckInput(SELF, ORG, scope)).hasPaidBaseDues).toBe(false);
  });

  it("counts only the year's event-less RV shelters, never an event's (playa-0i3qp.11.104)", async () => {
    const rvShelter = (id: string, eventId: string | null) => ({
      id,
      rvLengthFt: 30,
      rvAmperage: "30",
      "shelters.ownerUserId": SELF,
      "shelters.eventId": eventId,
      "shelters.year": 2026,
      "shelters.orgId": ORG,
    });
    const withShelters = (...rows: ReturnType<typeof rvShelter>[]) => {
      m.rows = (table, where) =>
        table === "shelters"
          ? rows
              .filter((row) => matches(where, row))
              .map(({ id, rvLengthFt, rvAmperage }) => ({ id, rvLengthFt, rvAmperage }))
          : [];
    };

    // An event's shelter whose year matches the annual year does not belong to the annual scope.
    withShelters(rvShelter("event-rv", "event-other"));
    expect((await fetchGateCheckInput(SELF, ORG, scope)).ownsRvShelter).toBe(false);

    withShelters(rvShelter("event-rv", "event-other"), rvShelter("annual-rv", null));
    expect((await fetchGateCheckInput(SELF, ORG, scope)).ownsRvShelter).toBe(true);
  });

  it("counts only the year's event-less waivers, never an event's (playa-0i3qp.11.122)", async () => {
    // An event's waiver whose year is the annual year is that event's, as the bulk read treats it.
    withSignedWaivers(signedWaiver("waiver-event", "event-x", 2026));
    expect((await fetchGateCheckInput(SELF, ORG, scope)).hasSignedWaiver).toBe(false);

    withSignedWaivers(signedWaiver("waiver-event", "event-x", 2026), signedWaiver("waiver-annual", null, 2026));
    expect((await fetchGateCheckInput(SELF, ORG, scope)).hasSignedWaiver).toBe(true);
  });

  it("requires a scope", () => {
    // @ts-expect-error -- a scope is required: no active-year or clock default remains.
    void (() => fetchGateCheckInput(SELF, ORG));
  });
});
