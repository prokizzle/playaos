"use server";

import { type BmArt, type BmEvent, currentBmYear, listBmArt, listBmEvents } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { playaResources } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, asc, eq } from "drizzle-orm";

export interface PlayaResource {
  id: string;
  title: string;
  summary: string | null;
  external_url: string | null;
  icon: string | null;
  category: string;
  first_timer_only: boolean;
}

export async function getPlayaResources(isFirstTimer: boolean): Promise<PlayaResource[]> {
  const { orgId } = await requireOrgContext();

  try {
    const rows = await dbAdmin.query.playaResources.findMany({
      columns: {
        id: true,
        title: true,
        summary: true,
        externalUrl: true,
        icon: true,
        category: true,
        firstTimerOnly: true,
      },
      where: isFirstTimer
        ? eq(playaResources.orgId, orgId)
        : and(eq(playaResources.orgId, orgId), eq(playaResources.firstTimerOnly, false)),
      orderBy: [asc(playaResources.sortOrder)],
    });

    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      summary: r.summary ?? null,
      external_url: r.externalUrl ?? null,
      icon: r.icon ?? null,
      category: r.category,
      first_timer_only: r.firstTimerOnly ?? false,
    }));
  } catch (error) {
    logError(error, { action: "getPlayaResources" });
    return [];
  }
}

/**
 * Burning Man events + art now come from the ingested `bm_*` tables (PLA-992)
 * rather than a request-time call to api.burningman.org.
 *
 * The limit is deliberately high, not the 50 the MCP tools use. This page ships
 * the whole set to a client component that does its own search and type filter,
 * so capping at 50 here would silently turn a filter over every event into a
 * filter over an arbitrary first 50.
 *
 * 20000 is headroom, not a guess: Burning Man published 2327 events, 1195 camps
 * and 328 art for 2026. An earlier 2000 would already have truncated the event
 * list — silently, because the client filters whatever it is handed. If a future
 * year ever exceeds this, `assertNotTruncated` logs rather than letting the page
 * quietly show a subset.
 */
const PORTAL_LIST_LIMIT = 20000;

/** A truncated list here is invisible in the UI, so say so in the logs. */
function assertNotTruncated(resource: string, received: number, total: number): void {
  if (total > received) {
    logError(new Error(`Playa ${resource} list truncated: showing ${received} of ${total}`), {
      action: `getPlaya${resource}`,
    });
  }
}

export type { BmArt, BmEvent } from "@playa-os/db";

export async function getPlayaEvents(): Promise<BmEvent[]> {
  const { items, total } = await listBmEvents({ year: currentBmYear(), limit: PORTAL_LIST_LIMIT });
  assertNotTruncated("Events", items.length, total);
  return items;
}

export async function getPlayaArt(): Promise<BmArt[]> {
  const { items, total } = await listBmArt({ year: currentBmYear(), limit: PORTAL_LIST_LIMIT });
  assertNotTruncated("Art", items.length, total);
  return items;
}

// Search events by keyword. Delegates to Postgres full-text search, which also
// covers the hosting camp's name — the old in-memory version matched the raw
// camp uid, so searching for a camp by name never worked.
export async function searchPlayaEvents(query: string): Promise<BmEvent[]> {
  const { items } = await listBmEvents({ year: currentBmYear(), query, limit: PORTAL_LIST_LIMIT });
  return items;
}

// Filter events by type label (eventType is an object: { label, abbr }).
export async function filterPlayaEventsByType(eventType: string): Promise<BmEvent[]> {
  const events = await getPlayaEvents();
  return events.filter((event) => event.eventType?.label === eventType);
}
