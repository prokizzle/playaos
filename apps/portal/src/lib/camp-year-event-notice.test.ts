import { describe, expect, it } from "vitest";

import { campYearEventNotice, campYearEventNotices } from "./camp-year-event-notice";

const EVENT_ID = "11111111-1111-4111-8111-111111111111";
const base = { eventId: EVENT_ID, link: "adopted" as const, publication: null, blocker: null };

describe("campYearEventNotice", () => {
  it("says nothing when the year has no event outcome", () => {
    expect(campYearEventNotice(2030, null)).toBeNull();
  });

  it("warns that an ambiguous year was not linked and points at the events list", () => {
    const notice = campYearEventNotice(2030, {
      eventId: null,
      link: "ambiguous",
      publication: null,
      blocker: "camp_year_event_ambiguous",
    });
    expect(notice).toMatchObject({ tone: "warning", href: "/admin/events" });
    expect(notice?.message).toContain("Several events fall in 2030");
  });

  it("names the reason a link was blocked", () => {
    const notice = campYearEventNotice(2030, {
      eventId: null,
      link: "blocked",
      publication: null,
      blocker: "camp_year_event_archived",
    });
    expect(notice).toMatchObject({ tone: "warning", href: "/admin/events" });
    expect(notice?.message).toBe("2030 has no linked event: the year's event is archived.");
  });

  it("falls back to a generic reason for an unknown blocker", () => {
    const notice = campYearEventNotice(2030, {
      eventId: null,
      link: "blocked",
      publication: null,
      blocker: "new_code",
    });
    expect(notice?.message).toBe("2030 has no linked event: its event could not be linked.");
  });

  it("asks for dates when an active year's event stays a draft, linking to its settings", () => {
    const notice = campYearEventNotice(2030, {
      ...base,
      publication: "needs_dates",
      blocker: "active_camp_year_requires_validated_event_dates_and_timezone",
    });
    expect(notice).toEqual({
      tone: "warning",
      message: "The 2030 event stays a draft until it has start and end dates and a timezone.",
      href: `/admin/events/${EVENT_ID}/edit`,
      linkLabel: "Add dates",
      recheckYear: 2030,
    });
  });

  it("warns about a linked event whose rollover source conflicts", () => {
    const notice = campYearEventNotice(2030, {
      ...base,
      blocker: "rollover_source_conflicts_with_existing_event_predecessor",
    });
    expect(notice).toMatchObject({ tone: "warning", href: `/admin/events/${EVENT_ID}/edit` });
  });

  it("reports a minted and an adopted event", () => {
    expect(campYearEventNotice(2031, { ...base, link: "minted" })).toMatchObject({
      tone: "info",
      message: "Created an event for 2031.",
    });
    expect(campYearEventNotice(2030, { ...base, publication: "published" })).toMatchObject({
      tone: "info",
      message: "2030 is linked to its existing event.",
    });
  });
});

describe("campYearEventNotice recheckYear", () => {
  it("offers a re-check on every warning, whose mapping is unresolved, and never on an info notice", () => {
    const warnings = [
      { eventId: null, link: "ambiguous" as const, publication: null, blocker: "camp_year_event_ambiguous" },
      { eventId: null, link: "blocked" as const, publication: null, blocker: "camp_year_event_archived" },
      { ...base, publication: "needs_dates" as const },
      { ...base, blocker: "rollover_source_event_mapping_missing" },
    ];
    for (const event of warnings) expect(campYearEventNotice(2030, event)?.recheckYear).toBe(2030);
    expect(campYearEventNotice(2030, { ...base, publication: "published" })?.recheckYear).toBeNull();
    expect(campYearEventNotice(2031, { ...base, link: "minted" })?.recheckYear).toBeNull();
  });
});

describe("campYearEventNotices", () => {
  it("says a started year is still in planning, with the reason", () => {
    const ambiguous = { eventId: null, link: "ambiguous" as const, publication: null, blocker: "x" };
    const archived = { ...base, link: "blocked" as const, blocker: "camp_year_event_archived" };
    const notices = campYearEventNotices([
      { year: 2031, event: base, activationBlocker: "import_unverified" },
      { year: 2032, event: { ...base, link: "minted" }, activationBlocker: "another_year_active" },
      { year: 2033, event: ambiguous, activationBlocker: "event_unresolved" },
      { year: 2034, event: archived, activationBlocker: "event_archived" },
      { year: 2035, event: base, activationBlocker: "later_year_finalized" },
    ]);
    expect(notices.map((n) => n.message)).toEqual([
      "2031 is still in planning: it was imported and is not verified yet. Ask a platform admin to verify it, or make the year active yourself.",
      "2032 is still in planning: another camp year is active. Close that year, then make this one active.",
      "2033 is still in planning. Several events fall in 2033, so none was linked to the camp year. Keep one event for 2033.",
      "2034 is still in planning: its event is archived and stays read-only. You can still make the year active yourself.",
      "2035 is still in planning: a later camp year is already finalized. Make this one active yourself if you need it.",
    ]);
    expect(notices.every((n) => n.tone === "warning")).toBe(true);
    expect(notices[2]?.recheckYear).toBe(2033);
  });

  it("keeps the years in order and drops those with nothing to say", () => {
    const notices = campYearEventNotices([
      { year: 2030, event: base },
      { year: 2031, event: null },
      { year: 2031, event: { ...base, link: "minted" } },
    ]);
    expect(notices.map((n) => n.message)).toEqual([
      "2030 is linked to its existing event.",
      "Created an event for 2031.",
    ]);
  });
});
