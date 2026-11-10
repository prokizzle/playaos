import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it, vi } from "vitest";

const { wheres } = vi.hoisted(() => ({ wheres: [] as unknown[] }));
vi.mock("@playa-os/db/client", () => {
  const chain = {
    from: () => chain,
    where: (where: unknown) => {
      wheres.push(where);
      return chain;
    },
    orderBy: async () => [],
  };
  return { dbAdmin: { select: () => chain } };
});

import { type AdminMeetingView, loadAdminMeetings, summarizeMeetings } from "./load-meetings";

const render = (where: unknown) => new PgDialect().sqlToQuery(where as SQL);

describe("loadAdminMeetings scope", () => {
  it("reads one event's meetings plus its migrated legacy year, by the shared rule (playa-0i3qp.11.22)", async () => {
    wheres.length = 0;
    await loadAdminMeetings("org-1", { year: 2026, eventId: "event-a" });

    const query = render(wheres[0]);
    expect(query.sql).toContain('"meetings"."event_id" = $1 or ("meetings"."event_id" is null and exists (');
    expect(query.sql).toMatch(/lcy\.org_id = \$2 and lcy\.event_id = \$3 and lcy\.source_year = "meetings"\."year"/);
    // The page's year is never bound: a same-year event B's legacy rows need B's own provenance row.
    expect(query.params).toEqual(["event-a", "org-1", "event-a", true, "org-1"]);
    expect(query.params).not.toContain(2026);
  });

  it("gives same-year events A and B the same rule bound only to their own id", async () => {
    wheres.length = 0;
    await loadAdminMeetings("org-1", { year: 2026, eventId: "event-a" });
    await loadAdminMeetings("org-1", { year: 2026, eventId: "event-b" });

    const [a, b] = [render(wheres[0]), render(wheres[1])];
    expect(b.sql).toBe(a.sql);
    expect(b.params).toEqual(["event-b", "org-1", "event-b", true, "org-1"]);
    expect(b.params).not.toContain("event-a");
  });

  it("reads the annual year's meetings that belong to no event", async () => {
    wheres.length = 0;
    await loadAdminMeetings("org-1", { year: 2026, eventId: null });

    const query = render(wheres[0]);
    expect(query.sql).toContain('"meetings"."event_id" is null');
    expect(query.params).toEqual([2026, true, "org-1"]);
  });
});

function meeting(overrides: Partial<AdminMeetingView> = {}): AdminMeetingView {
  return {
    id: "m-1",
    title: "All-Hands",
    description: null,
    isMandatory: false,
    targetGroup: "all_members",
    date_options: [],
    ...overrides,
  };
}

describe("summarizeMeetings", () => {
  it("counts meetings, mandatory meetings, and RSVPs across date options", () => {
    expect(
      summarizeMeetings([
        meeting({
          isMandatory: true,
          date_options: [
            {
              id: "d-1",
              starts_at: "2026-08-25T09:00:00Z",
              ends_at: null,
              location: null,
              rsvps: [
                { id: "r-1", user: { id: "u-1", name: "Ada" } },
                { id: "r-2", user: { id: "u-2", name: "Ben" } },
              ],
            },
          ],
        }),
        meeting({ id: "m-2", title: "Optional" }),
      ]),
    ).toEqual({ totalMeetings: 2, mandatoryCount: 1, totalRsvps: 2 });
  });
});
