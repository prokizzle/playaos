/**
 * Every published write route that touches an event must decide what an archived event means for
 * it (ADR-128/132, playa-0i3qp.11.2.34). A route file that declares a write and mentions an event
 * has to be listed below: either it refuses archived events, or it is reconciliation, or the
 * decision is filed elsewhere. A new event-scoped write file fails this test until it is classified.
 */

import { describe, expect, it } from "vitest";

import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

type Classification =
  /**
   * Refuses an archived event: write-mode scope, a row check, or a mapped domain refusal. `via`
   * names the portal-data module that refuses, for a route that only rethrows its error.
   */
  | { kind: "refuses"; via?: string }
  /** Reconciliation of money already owed or paid; stays writable on an archived event. */
  | { kind: "reconciliation"; why: string }
  /** The archived-event decision is owned by another bead. */
  | { kind: "deferred"; bead: string; why: string }
  /** Mentions an event, but none of its writes is event-scoped. */
  | { kind: "not-event-scoped"; why: string };

const ROUTES_DIR = path.resolve(__dirname, "../routes");
const PORTAL_DATA_SRC = path.resolve(__dirname, "../../../../packages/portal-data/src");

const CLASSIFIED: Record<string, Classification> = {
  "embed/admin/applications.ts": { kind: "refuses" },
  "embed/admin/dues.ts": { kind: "reconciliation", why: "admin dues record payments" },
  "embed/applications.ts": { kind: "refuses" },
  "embed/waivers.ts": { kind: "refuses" },
  "v1/accounts-admin.ts": { kind: "refuses" },
  "v1/application-messaging.ts": { kind: "refuses", via: "@playa-os/portal-data/applications/messaging" },
  "v1/applications-admin.ts": { kind: "refuses" },
  // nudge_interest resolves its scope with access "write"; checkout and rental_status refuse an archived
  // rental's event in their portal-data writers; mark_paid and return are reconciliation (deposits
  // settled after the event); add, bike_status and booking_link touch org inventory or send a link.
  "v1/admin-bikes.ts": { kind: "refuses" },
  "v1/bike-rentals.ts": { kind: "not-event-scoped", why: "bike rentals are annual" },
  "v1/bikes.ts": { kind: "refuses", via: "@playa-os/portal-data/bikes/cancel-rental" },
  "v1/member-bikes.ts": { kind: "refuses" },
  "v1/camp-settings-admin.ts": { kind: "refuses" },
  "v1/documents-management.ts": { kind: "refuses" },
  "v1/documents.ts": { kind: "refuses" },
  "v1/dues.ts": { kind: "reconciliation", why: "dues record payments" },
  "v1/emails-admin.ts": { kind: "refuses" },
  "v1/givebutter-catalog-admin.ts": { kind: "refuses" },
  "v1/givebutter-widgets-admin.ts": { kind: "refuses" },
  "v1/important-dates-admin.ts": { kind: "refuses" },
  "v1/meetings.ts": { kind: "refuses", via: "@playa-os/portal-data/meetings/write" },
  "v1/members-admin-operations.ts": {
    kind: "deferred",
    bead: "playa-0i3qp.11.2.35",
    why: "member admin operations (Q8)",
  },
  "v1/member-onboarding.ts": { kind: "refuses" },
  "v1/member-self-profile.ts": { kind: "refuses" },
  "v1/members.ts": { kind: "not-event-scoped", why: "profile writes are not event-scoped" },
  "v1/notifications.ts": {
    kind: "not-event-scoped",
    why: "an event push only picks its audience and writes no event data; archived and draft events may be pushed to (ADR-132 exception)",
  },
  "v1/onboarding.ts": { kind: "refuses", via: "@playa-os/portal-data/onboarding/member-checklist-writes" },
  "v1/org.ts": { kind: "not-event-scoped", why: "org settings are not event-scoped" },
  "v1/packing.ts": { kind: "not-event-scoped", why: "packing status is year-keyed; eventId only picks the year" },
  "v1/packing-organizer.ts": {
    kind: "not-event-scoped",
    why: "containers and placements are year-keyed; the routes take no eventId",
  },
  "v1/payments-admin.ts": { kind: "refuses" },
  "v1/photo-exports.ts": { kind: "reconciliation", why: "an export reads an archived event's photos" },
  "v1/sap.ts": { kind: "refuses" },
  "v1/scholarships-admin.ts": {
    kind: "reconciliation",
    why: "refresh mirrors Givebutter's active and use counts onto the code",
  },
  "v1/scholarships.ts": { kind: "refuses", via: "@playa-os/portal-data/scholarships/write" },
  "v1/sheetdb.ts": { kind: "reconciliation", why: "bookkeeping sheets sync is an export" },
  "v1/shelter-payer-requests.ts": { kind: "refuses" },
  "v1/shelter-self.ts": { kind: "refuses", via: "@playa-os/portal-data/shelters/owner" },
  "v1/shelter-social.ts": { kind: "refuses", via: "@playa-os/portal-data/shelters/social" },
  "v1/shelters-admin-operations.ts": { kind: "refuses" },
  "v1/shelters.ts": { kind: "refuses" },
  "v1/shift-member-mobile.ts": { kind: "refuses" },
  "v1/shift-operations.ts": { kind: "refuses" },
  "v1/shift-workflow.ts": { kind: "refuses" },
  "v1/shifts.ts": { kind: "refuses" },
  "v1/summer-camp.ts": { kind: "not-event-scoped", why: "summer-camp RSVP is not event-scoped" },
  "v1/tickets.ts": { kind: "refuses" },
  "v1/vehicle-passes.ts": { kind: "refuses" },
};

const WRITE_ROUTE = /method:\s*"(post|put|patch|delete)"|\.(post|put|patch|delete)\(/;
const MENTIONS_EVENT = /eventId|EventScope|event_id/;
/** What a refusing file uses: write-mode scope, a row check, or a mapped domain refusal. */
const REFUSAL_MARKER = /access:\s*"write"|assertRowEventWritable|EventReadOnlyError|event_read_only/;

/** A delegated refusal counts when the route imports the module and the module itself refuses. */
function refuses(source: string, classification: Classification): boolean {
  if (classification.kind !== "refuses") return false;
  if (REFUSAL_MARKER.test(source)) return true;
  const { via } = classification;
  if (!via?.startsWith("@playa-os/portal-data/") || !source.includes(`from "${via}"`)) return false;
  const modulePath = path.join(PORTAL_DATA_SRC, `${via.slice("@playa-os/portal-data/".length)}.ts`);
  return /assertEventWritable|EventReadOnlyError/.test(readFileSync(modulePath, "utf8"));
}

function routeFiles(dir: string, base = dir): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return name === "__tests__" ? [] : routeFiles(full, base);
    if (!name.endsWith(".ts") || name.endsWith(".test.ts")) return [];
    return [path.relative(base, full).split(path.sep).join("/")];
  });
}

const sources = new Map(
  routeFiles(ROUTES_DIR)
    .filter((file) => file.startsWith("v1/") || file.startsWith("embed/"))
    .map((file) => [file, readFileSync(path.join(ROUTES_DIR, file), "utf8")]),
);

describe("archived-event write route coverage (ADR-128/132)", () => {
  it("classifies every route file that writes and mentions an event", () => {
    // Arrange
    const eventScopedWriters = [...sources].filter(
      ([, source]) => WRITE_ROUTE.test(source) && MENTIONS_EVENT.test(source),
    );

    // Act
    const unclassified = eventScopedWriters.map(([file]) => file).filter((file) => !(file in CLASSIFIED));

    // Assert
    expect(unclassified).toEqual([]);
  });

  it("finds a refusal in every file classified as refusing", () => {
    // Act
    const missing = Object.entries(CLASSIFIED)
      .filter(([, classification]) => classification.kind === "refuses")
      .filter(([file, classification]) => !refuses(sources.get(file) ?? "", classification))
      .map(([file]) => file);

    // Assert
    expect(missing).toEqual([]);
  });

  describe("a refusal delegated to a portal-data module (via)", () => {
    const via = "@playa-os/portal-data/bikes/cancel-rental";

    it("counts when the route imports the module and the module refuses", () => {
      // Act
      const counted = refuses(`import { cancelMemberBikeRental } from "${via}";`, { kind: "refuses", via });

      // Assert
      expect(counted).toBe(true);
    });

    it("does not count when the route never imports the via module", () => {
      // Act
      const counted = refuses(`import { cancelBikeRental } from "@playa-os/db";`, { kind: "refuses", via });

      // Assert
      expect(counted).toBe(false);
    });

    it("does not count when the via module has no refusal of its own", () => {
      // Arrange: active-year reads the configured year and never checks an event.
      const noRefusal = "@playa-os/portal-data/settings/camp-year-lifecycle-reads";

      // Act
      const counted = refuses(`import { getActiveYear } from "${noRefusal}";`, { kind: "refuses", via: noRefusal });

      // Assert
      expect(counted).toBe(false);
    });
  });

  it("lists only route files that exist", () => {
    // Act
    const stale = Object.keys(CLASSIFIED).filter((file) => !sources.has(file));

    // Assert
    expect(stale).toEqual([]);
  });
});
