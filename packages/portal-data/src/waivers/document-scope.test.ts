import { ValidationError } from "@playa-os/portal-infra/errors";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { findEvent, comparisonYear } = vi.hoisted(() => ({ findEvent: vi.fn(), comparisonYear: vi.fn() }));

vi.mock("@playa-os/db/client", () => ({ dbAdmin: { query: { events: { findFirst: findEvent } } } }));
vi.mock("@playa-os/db/schema", () => ({ events: { id: "id", orgId: "org_id", startDate: "start_date" } }));
vi.mock("../members/event-requirement-status", () => ({ loadEventComparisonYear: comparisonYear }));

import { DOCUMENT_SCOPE_MISSING, documentWaiverScope } from "./document-scope";

beforeEach(() => {
  findEvent.mockReset().mockResolvedValue({ startDate: "2031-08-25" });
  comparisonYear.mockReset().mockResolvedValue(2031);
});

describe("documentWaiverScope (playa-0i3qp.11.4.8)", () => {
  it("places an event document in its event, with its stamped year", async () => {
    await expect(documentWaiverScope("org-1", { eventId: "event-a", year: 2030 })).resolves.toEqual({
      kind: "event",
      eventId: "event-a",
      year: 2030,
    });
    expect(findEvent).not.toHaveBeenCalled();
  });

  it("gives an event document without a year the event's comparison year", async () => {
    await expect(documentWaiverScope("org-1", { eventId: "event-a", year: null })).resolves.toEqual({
      kind: "event",
      eventId: "event-a",
      year: 2031,
    });
    expect(comparisonYear).toHaveBeenCalledWith("org-1", "event-a", "2031-08-25");
  });

  it("places a year-only document in the annual scope", async () => {
    await expect(documentWaiverScope("org-1", { eventId: null, year: 2029 })).resolves.toEqual({
      kind: "annual",
      year: 2029,
    });
  });

  it("refuses a document with neither an event nor a year", async () => {
    const error = await documentWaiverScope("org-1", { eventId: null, year: null }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ValidationError);
    expect(error).toMatchObject({ message: DOCUMENT_SCOPE_MISSING });
  });

  it("refuses an event document whose event has no year to compare", async () => {
    comparisonYear.mockResolvedValue(null);
    await expect(documentWaiverScope("org-1", { eventId: "event-a" })).rejects.toBeInstanceOf(ValidationError);
  });

  it("refuses an event document whose event is not in the org", async () => {
    findEvent.mockResolvedValue(undefined);
    await expect(documentWaiverScope("org-1", { eventId: "event-x" })).rejects.toBeInstanceOf(ValidationError);
    expect(comparisonYear).not.toHaveBeenCalled();
  });
});
