import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  executeRows: [] as unknown[],
  executeCalls: [] as unknown[],
  selectRows: [] as unknown[],
  countRows: [] as unknown[],
  profileRow: null as unknown,
  updateSet: null as unknown,
  whereCalls: [] as unknown[],
  limitArg: null as number | null,
}));

vi.mock("@playa-os/db/client", () => {
  /**
   * The list query ends in `.limit()`; the count query is awaited straight off `.where()`.
   * So `where()` returns a REAL promise with the remaining chain methods attached, rather than
   * a plain object carrying a hand-rolled `then` (which is both a lint error and a subtly
   * wrong thenable).
   */
  const chain = (rows: () => unknown[]) => {
    // biome-ignore lint/suspicious/noExplicitAny: test double for a fluent builder
    const settled = () => Promise.resolve(rows()) as any;
    const obj = {
      from: () => obj,
      where: (w: unknown) => {
        mocks.whereCalls.push(w);
        const p = settled();
        p.orderBy = () => p;
        p.limit = (n: number) => {
          mocks.limitArg = n;
          return settled();
        };
        return p;
      },
    };
    return obj;
  };
  return {
    dbAdmin: {
      // `select` is used for both the list (ends in .limit) and the count (awaited directly).
      select: (cols: Record<string, unknown>) => chain(() => ("count" in cols ? mocks.countRows : mocks.selectRows)),
      execute: (q: unknown) => {
        mocks.executeCalls.push(q);
        return Promise.resolve(mocks.executeRows);
      },
      query: { profiles: { findFirst: () => Promise.resolve(mocks.profileRow) } },
      update: () => ({
        set: (v: unknown) => {
          mocks.updateSet = v;
          return { where: () => Promise.resolve(undefined) };
        },
      }),
    },
  };
});

import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";

import {
  countUnreadNotifications,
  countUnreadNotificationsForNav,
  getNotificationsLastSeenAt,
  listNotificationsForProfile,
  markNotificationsSeen,
} from "./inbox";

const ORG = "org-1";
const ME = "profile-1";

/**
 * Render a captured Drizzle predicate to real SQL + params.
 *
 * JSON.stringify cannot be used here — a Drizzle predicate holds column objects that reference
 * their table, which references its columns, so it is circular. Rendering through the dialect
 * also means these assertions check what Postgres would actually receive.
 */
const dialect = new PgDialect();
function rendered(where: unknown): { sql: string; params: unknown[] } {
  const q = dialect.sqlToQuery(where as SQL);
  return { sql: q.sql, params: q.params };
}

function row(over: Partial<Record<string, unknown>> = {}) {
  return {
    id: "n1",
    category: "shift_reminder",
    title: "Shift tomorrow",
    body: "Kitchen, 09:00",
    data: {},
    createdAt: "2026-07-20T00:00:00.000Z",
    ...over,
  };
}

beforeEach(() => {
  mocks.executeRows = [];
  mocks.executeCalls = [];
  mocks.selectRows = [];
  mocks.countRows = [];
  mocks.profileRow = null;
  mocks.updateSet = null;
  mocks.whereCalls = [];
  mocks.limitArg = null;
});

describe("listNotificationsForProfile", () => {
  it("marks everything unread when the inbox has never been opened", async () => {
    mocks.selectRows = [row({ createdAt: "2020-01-01T00:00:00.000Z" })];

    const [n] = await listNotificationsForProfile({ orgId: ORG, profileId: ME, lastSeenAt: null });

    // A null high-water mark is "never looked", not "everything already seen". Getting this
    // backwards would silently hide every notification a member has ever received.
    expect(n.unread).toBe(true);
  });

  it("splits read from unread on the high-water mark", async () => {
    mocks.selectRows = [
      row({ id: "new", createdAt: "2026-07-20T00:00:01.000Z" }),
      row({ id: "old", createdAt: "2026-07-19T23:59:59.000Z" }),
    ];

    const result = await listNotificationsForProfile({
      orgId: ORG,
      profileId: ME,
      lastSeenAt: "2026-07-20T00:00:00.000Z",
    });

    expect(result.find((n) => n.id === "new")?.unread).toBe(true);
    expect(result.find((n) => n.id === "old")?.unread).toBe(false);
  });

  it("treats a notification created exactly at the mark as read", async () => {
    const at = "2026-07-20T00:00:00.000Z";
    mocks.selectRows = [row({ createdAt: at })];

    const [n] = await listNotificationsForProfile({ orgId: ORG, profileId: ME, lastSeenAt: at });

    // Strictly-greater. Inclusive would re-flag the newest notification as unread on every
    // visit, because marking seen stamps the moment the page was opened.
    expect(n.unread).toBe(false);
  });

  it("rejects any link that is not a same-site absolute path", async () => {
    // sendPush/broadcastNotification accept an arbitrary `link`, and the inbox renders it as a
    // next/link href — so a stored scheme or off-site URL would be clickable in the member's
    // inbox. Every legitimate value (CATEGORY_LINKS) is a "/…" path.
    mocks.selectRows = [
      row({ id: "js", data: { link: "javascript:alert(1)" } }),
      row({ id: "js-case", data: { link: "JavaScript:alert(1)" } }),
      row({ id: "data-uri", data: { link: "data:text/html,<script>alert(1)</script>" } }),
      row({ id: "absolute", data: { link: "https://evil.example/steal" } }),
      row({ id: "proto-rel", data: { link: "//evil.example/steal" } }),
      row({ id: "backslash", data: { link: "/\\evil.example" } }),
      row({ id: "bare", data: { link: "member/shifts" } }),
      row({ id: "ok", data: { link: "/member/shifts" } }),
      row({ id: "ok-query", data: { link: "/member/shifts?year=2026#top" } }),
    ];

    const byId = new Map(
      (await listNotificationsForProfile({ orgId: ORG, profileId: ME, lastSeenAt: null })).map((n) => [n.id, n]),
    );

    for (const id of ["js", "js-case", "data-uri", "absolute", "proto-rel", "backslash", "bare"]) {
      expect(byId.get(id)?.link, `${id} must not be linkable`).toBeNull();
    }
    // Same-site paths still work, including query and hash.
    expect(byId.get("ok")?.link).toBe("/member/shifts");
    expect(byId.get("ok-query")?.link).toBe("/member/shifts?year=2026#top");
  });

  it("extracts a string data.link and ignores anything else", async () => {
    mocks.selectRows = [
      row({ id: "s", data: { link: "/member/shifts" } }),
      row({ id: "empty", data: { link: "" } }),
      row({ id: "obj", data: { link: { href: "/x" } } }),
      row({ id: "none", data: {} }),
      row({ id: "null-data", data: null }),
    ];

    const byId = new Map(
      (await listNotificationsForProfile({ orgId: ORG, profileId: ME, lastSeenAt: null })).map((n) => [n.id, n]),
    );

    expect(byId.get("s")?.link).toBe("/member/shifts");
    // Anything non-string must yield null rather than rendering href="[object Object]".
    expect(byId.get("empty")?.link).toBeNull();
    expect(byId.get("obj")?.link).toBeNull();
    expect(byId.get("none")?.link).toBeNull();
    expect(byId.get("null-data")?.link).toBeNull();
  });

  it("bounds the result set", async () => {
    await listNotificationsForProfile({ orgId: ORG, profileId: ME, lastSeenAt: null });
    expect(mocks.limitArg).toBe(100);

    await listNotificationsForProfile({ orgId: ORG, profileId: ME, lastSeenAt: null, limit: 5 });
    expect(mocks.limitArg).toBe(5);
  });

  it("scopes the query by org", async () => {
    await listNotificationsForProfile({ orgId: ORG, profileId: ME, lastSeenAt: null });
    // Tenant scoping is not optional; assert on the rendered predicate rather than trusting
    // the call site.
    expect(mocks.whereCalls).toHaveLength(1);
    const { sql, params } = rendered(mocks.whereCalls[0]);
    expect(sql).toContain('"org_id"');
    expect(params).toContain(ORG);
    // Recipient matching must be the array containment the GIN index serves, not a scan.
    expect(sql).toContain("@> ARRAY[");
    expect(params).toContain(ME);
  });
});

describe("countUnreadNotifications", () => {
  it("returns the count", async () => {
    mocks.countRows = [{ count: 3 }];
    expect(await countUnreadNotifications({ orgId: ORG, profileId: ME, lastSeenAt: null })).toBe(3);
  });

  it("returns 0 rather than undefined when the count query yields no row", async () => {
    mocks.countRows = [];
    expect(await countUnreadNotifications({ orgId: ORG, profileId: ME, lastSeenAt: null })).toBe(0);
  });

  it("adds a created_at predicate only when a mark exists", async () => {
    mocks.countRows = [{ count: 0 }];

    await countUnreadNotifications({ orgId: ORG, profileId: ME, lastSeenAt: null });
    const withoutMark = rendered(mocks.whereCalls.at(-1));

    await countUnreadNotifications({ orgId: ORG, profileId: ME, lastSeenAt: "2026-07-20T00:00:00.000Z" });
    const withMark = rendered(mocks.whereCalls.at(-1));

    // With no mark every addressed notification is unread. Comparing created_at against NULL
    // instead would make the count silently zero for exactly the members who never looked.
    expect(withoutMark.sql).not.toContain("created_at");
    expect(withMark.sql).toContain('"created_at" >');
    expect(withMark.params).toContain("2026-07-20T00:00:00.000Z");
  });
});

describe("countUnreadNotificationsForNav", () => {
  it("returns the count in a single query", () => {
    mocks.executeRows = [{ count: 7 }];
    return countUnreadNotificationsForNav({ orgId: ORG, profileId: ME }).then((n) => {
      expect(n).toBe(7);
      // One round trip. The member layout renders on every member page, so composing
      // getNotificationsLastSeenAt + countUnreadNotifications here would double its cost.
      expect(mocks.executeCalls).toHaveLength(1);
    });
  });

  it("returns 0 when the query yields no row", async () => {
    mocks.executeRows = [];
    expect(await countUnreadNotificationsForNav({ orgId: ORG, profileId: ME })).toBe(0);
  });

  it("treats a NULL high-water mark as everything-unread, and scopes by org", async () => {
    mocks.executeRows = [{ count: 1 }];
    await countUnreadNotificationsForNav({ orgId: ORG, profileId: ME });

    const { sql, params } = rendered(mocks.executeCalls[0]);
    // '-infinity' is what makes a never-opened inbox count as fully unread. Comparing
    // created_at against a bare NULL would make every such member's badge read 0.
    expect(sql).toContain("-infinity");
    expect(sql).toContain("@> ARRAY[");
    expect(params).toContain(ORG);
    expect(params).toContain(ME);
  });
});

describe("getNotificationsLastSeenAt", () => {
  it("returns null when the profile has never opened the inbox", async () => {
    mocks.profileRow = { notificationsLastSeenAt: null };
    expect(await getNotificationsLastSeenAt({ orgId: ORG, profileId: ME })).toBeNull();
  });

  it("returns null when no profile row matches", async () => {
    mocks.profileRow = undefined;
    expect(await getNotificationsLastSeenAt({ orgId: ORG, profileId: ME })).toBeNull();
  });

  it("returns the stored mark", async () => {
    mocks.profileRow = { notificationsLastSeenAt: "2026-07-20T00:00:00.000Z" };
    expect(await getNotificationsLastSeenAt({ orgId: ORG, profileId: ME })).toBe("2026-07-20T00:00:00.000Z");
  });
});

describe("markNotificationsSeen", () => {
  it("never moves the mark backwards", async () => {
    await markNotificationsSeen({ orgId: ORG, profileId: ME });

    // Two tabs, or a retried request, must not resurrect already-seen notifications as unread.
    // A bare `set(now())` would allow exactly that when requests land out of order.
    // Rendered through the dialect for the same reason as the predicates above: the assigned
    // value is a Drizzle SQL fragment holding a column, so it is circular.
    const set = mocks.updateSet as Record<string, unknown>;
    expect(rendered(set.notificationsLastSeenAt).sql).toContain("greatest");
  });
});
