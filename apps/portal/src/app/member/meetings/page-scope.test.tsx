import type { ReactNode } from "react";

import { applications, meetingDateOptions, meetingRsvps, meetings, profiles } from "@playa-os/db/schema";
import { PgDialect } from "drizzle-orm/pg-core";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { eventScopeFixture } from "@/__tests__/event-scope-fixture";

/**
 * Member meetings page on the request scope (ADR-132, playa-0i3qp.11.2.22). High-risk paths:
 * - event A lists A's meetings or legacy event-less meetings of the year A was migrated from, never
 *   event B's (the provenance lookup carries the org and A);
 * - the annual path binds the scope's year with `event_id is null`, never the server clock;
 * - an unrenderable scope reads no meetings at all;
 * - the date-option, RSVP-count and my-RSVP reads all carry the org, and my RSVPs are limited to
 *   the scoped meetings;
 * - the RSVP actions are bound to the rendered scope token.
 */

interface Read {
  table: unknown;
  where: unknown;
}

const h = vi.hoisted(() => ({
  mockRequireOrgContext: vi.fn(),
  mockRequireAdminContext: vi.fn(),
  mockGetScope: vi.fn(),
  mockSelect: vi.fn(),
  mockRsvp: vi.fn(),
  mockCancel: vi.fn(),
  memberEventOptions: { allowEvent: () => true },
  reads: [] as Read[],
  rowsFor: (_table: unknown): unknown[] => [],
  cardProps: [] as Array<{ meeting: { id: string; title: string }; actions: Record<string, unknown> }>,
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: h.mockRequireOrgContext,
  requireAdminContext: h.mockRequireAdminContext,
}));
vi.mock("@/lib/request-event-scope", () => ({
  getRequestEventScope: h.mockGetScope,
  eventScopeToken: (scope: { kind: string; event?: { id: string }; year?: number }) =>
    scope.kind === "event" ? scope.event?.id : `annual:${scope.year}`,
}));
vi.mock("@/lib/request-event-context", () => ({ MEMBER_EVENT_OPTIONS: h.memberEventOptions }));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { select: h.mockSelect } }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("@playaos/ui-kit", () => ({
  Card: ({ children }: { children?: ReactNode }) => <section>{children}</section>,
}));
vi.mock("@/components/event-required-notice", () => ({
  EventRequiredNotice: ({ year, action }: { year: number; action: string }) => (
    <p>
      choose-event:{year}:{action}
    </p>
  ),
}));
vi.mock("./actions", () => ({ rsvpToMeeting: h.mockRsvp, cancelRsvp: h.mockCancel }));
vi.mock("./meeting-rsvp-card", () => ({
  MeetingRsvpCard: (props: { meeting: { id: string; title: string }; actions: Record<string, unknown> }) => {
    h.cardProps.push(props);
    return <article>{props.meeting.title}</article>;
  },
}));

const { default: MemberMeetingsPage } = await import("./page");

const EVENT_A = eventScopeFixture({ id: "event-a", name: "Main Burn" }, 2026);

/** A thenable select chain that records its table and WHERE and resolves that table's rows. */
function selectChain() {
  const read: Read = { table: undefined, where: undefined };
  const rows = () => Promise.resolve(h.rowsFor(read.table));
  const chain = {
    from: vi.fn((table: unknown) => {
      read.table = table;
      h.reads.push(read);
      return chain;
    }),
    where: vi.fn((condition: unknown) => {
      read.where = condition;
      return chain;
    }),
    orderBy: vi.fn(rows),
    limit: vi.fn(rows),
    // biome-ignore lint/suspicious/noThenProperty: mock thenable for the Drizzle select chain
    then: (resolve: (value: unknown[]) => unknown, reject: (reason: unknown) => unknown) =>
      rows().then(resolve, reject),
  };
  return chain;
}

function renderedWheres(table: unknown) {
  const matches = h.reads.filter((read) => read.table === table);
  return matches.map((read) => {
    if (!read.where) throw new Error("read was never filtered");
    return new PgDialect().sqlToQuery(read.where as Parameters<PgDialect["sqlToQuery"]>[0]);
  });
}

function onlyWhere(table: unknown) {
  const [where] = renderedWheres(table);
  if (!where) throw new Error("table was never read");
  return where;
}

const MEETING_ROWS = [
  { id: "m-1", title: "All hands", description: null, isMandatory: false, targetGroup: "all_members" },
  { id: "m-2", title: "Admin sync", description: null, isMandatory: false, targetGroup: "admins" },
];

beforeEach(() => {
  for (const mock of [
    h.mockRequireOrgContext,
    h.mockRequireAdminContext,
    h.mockGetScope,
    h.mockSelect,
    h.mockRsvp,
    h.mockCancel,
  ]) {
    mock.mockReset();
  }
  h.reads.length = 0;
  h.cardProps.length = 0;
  h.rowsFor = (table) => {
    if (table === meetings) return MEETING_ROWS;
    if (table === meetingDateOptions) {
      return [
        { id: "o-1", meetingId: "m-1", startsAt: "2099-08-20T18:00:00Z", endsAt: null, location: null },
        { id: "o-2", meetingId: "m-2", startsAt: "2099-08-21T18:00:00Z", endsAt: null, location: null },
      ];
    }
    if (table === meetingRsvps) return [{ id: "r-1", dateOptionId: "o-1", meetingId: "m-1" }];
    return [];
  };
  h.mockRequireOrgContext.mockResolvedValue({ orgId: "org-1", profileId: "member-1", role: "member" });
  h.mockGetScope.mockResolvedValue(EVENT_A);
  h.mockSelect.mockImplementation(() => selectChain());
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe("member meetings page scope", () => {
  it("keys the page root by the scope token, so switching events remounts every form", async () => {
    const keyFor = async (scope: unknown) => {
      h.mockGetScope.mockResolvedValue(scope);
      return ((await MemberMeetingsPage()) as { key: string | null }).key;
    };

    const keyA = await keyFor(EVENT_A);
    const keyB = await keyFor(eventScopeFixture({ id: "event-b", name: "Other Event" }, 2026));
    const keyAgain = await keyFor(EVENT_A);

    expect(keyA).toBeTruthy();
    expect(keyB).not.toBe(keyA);
    // Revalidating the same scope keeps the key, so drafts survive.
    expect(keyAgain).toBe(keyA);
  });

  it("resolves the member scope with the member operation and published-only options", async () => {
    renderToStaticMarkup(await MemberMeetingsPage());

    expect(h.mockGetScope).toHaveBeenCalledWith(
      { orgId: "org-1", profileId: "member-1", role: "member" },
      "read_member_event",
      h.memberEventOptions,
    );
  });

  it("reads event A's meetings or A's legacy camp year, carrying A and the org, never B", async () => {
    renderToStaticMarkup(await MemberMeetingsPage());

    const { sql, params } = onlyWhere(meetings);
    expect(sql).toContain('"meetings"."org_id" = $');
    expect(sql).toContain('"meetings"."is_active" = $');
    expect(sql).toMatch(/"meetings"\."event_id" = \$\d+ or \("meetings"\."event_id" is null and exists \(/);
    // Legacy event-less rows come only through A's provenance row in this org.
    expect(sql).toMatch(/lcy\.org_id = \$\d+ and lcy\.event_id = \$\d+ and lcy\.source_year = "meetings"\."year"/);
    expect(params).toEqual(expect.arrayContaining(["org-1", "event-a"]));
    expect(params.filter((p) => p === "event-a")).toHaveLength(2);
    expect(params).not.toContain("event-b");
    expect(params).not.toContain(2026);
  });

  it("binds the annual scope's year, not the clock, and only event-less meetings", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2031-06-01T12:00:00Z"));
    h.mockGetScope.mockResolvedValue({ kind: "annual", year: 2026 });

    renderToStaticMarkup(await MemberMeetingsPage());

    const { sql, params } = onlyWhere(meetings);
    expect(sql).toContain('("meetings"."event_id" is null and "meetings"."year" = $');
    expect(params).toContain(2026);
    expect(params).not.toContain(2031);
  });

  it("scopes the date-option, RSVP-count and my-RSVP reads to the org and the scoped meetings", async () => {
    renderToStaticMarkup(await MemberMeetingsPage());

    const options = onlyWhere(meetingDateOptions);
    expect(options.sql).toContain('"meeting_date_options"."org_id" = $');
    expect(options.sql).toContain('"meeting_date_options"."meeting_id" in (');
    expect(options.params).toEqual(expect.arrayContaining(["org-1", "m-1", "m-2"]));

    const [counts, mine] = renderedWheres(meetingRsvps);
    if (!counts || !mine) throw new Error("expected two meeting_rsvps reads");
    expect(counts.sql).toContain('"meeting_rsvps"."org_id" = $');
    expect(counts.sql).toContain('"meeting_rsvps"."date_option_id" in (');
    expect(counts.params).toEqual(expect.arrayContaining(["org-1", "o-1", "o-2"]));

    expect(mine.sql).toContain('"meeting_rsvps"."user_id" = $');
    expect(mine.sql).toContain('"meeting_rsvps"."org_id" = $');
    expect(mine.sql).toContain('"meeting_rsvps"."meeting_id" in (');
    expect(mine.params).toEqual(expect.arrayContaining(["member-1", "org-1", "m-1", "m-2"]));
  });

  it("filters admin meetings by the context role without re-reading the profile", async () => {
    const memberHtml = renderToStaticMarkup(await MemberMeetingsPage());
    expect(memberHtml).toContain("All hands");
    expect(memberHtml).not.toContain("Admin sync");

    h.mockRequireOrgContext.mockResolvedValue({ orgId: "org-1", profileId: "member-1", role: "admin" });
    const adminHtml = renderToStaticMarkup(await MemberMeetingsPage());
    expect(adminHtml).toContain("Admin sync");

    expect(h.reads.some((read) => read.table === profiles)).toBe(false);
    expect(h.reads.filter((read) => read.table === applications)).toHaveLength(2);
  });

  it("binds the RSVP actions to the rendered scope token", async () => {
    renderToStaticMarkup(await MemberMeetingsPage());

    const card = h.cardProps[0];
    if (!card) throw new Error("no meeting card rendered");
    const { rsvp, cancel } = card.actions as {
      rsvp: (meetingId: string, dateOptionId: string) => unknown;
      cancel: (meetingId: string) => unknown;
    };
    rsvp("m-1", "o-1");
    cancel("m-1");
    expect(h.mockRsvp).toHaveBeenCalledWith("event-a", "m-1", "o-1");
    expect(h.mockCancel).toHaveBeenCalledWith("event-a", "m-1");
  });

  it("renders the event picker notice and reads nothing when the year has several events", async () => {
    h.mockGetScope.mockResolvedValue({ kind: "event_required", year: 2026, candidates: [] });

    const html = renderToStaticMarkup(await MemberMeetingsPage());

    expect(html).toContain("choose-event:2026:/member/meetings");
    expect(h.mockSelect).not.toHaveBeenCalled();
  });

  it("returns not found for an unknown explicit event and reads nothing", async () => {
    h.mockGetScope.mockResolvedValue({ kind: "event_not_found" });

    const rendering = (async () => renderToStaticMarkup(await MemberMeetingsPage()))();
    await expect(rendering).rejects.toThrow("NEXT_NOT_FOUND");
    expect(h.mockSelect).not.toHaveBeenCalled();
  });

  it("tells the member to check back when the camp has no year set up, and reads nothing", async () => {
    h.mockGetScope.mockResolvedValue({ kind: "year_required", reason: "no_active_year" });

    const html = renderToStaticMarkup(await MemberMeetingsPage());

    expect(html).toContain("set up this year yet. Check back soon.");
    expect(h.mockSelect).not.toHaveBeenCalled();
  });
});
