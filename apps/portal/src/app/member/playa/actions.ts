"use server";

import { dbAdmin } from "@playa-os/db/client";
import { playaResources } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { fetchPlayaArt, fetchPlayaEvents, type PlayaArt, type PlayaEvent } from "@playa-os/shared/playa";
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
 * Burning Man events + art come from the shared canonical module
 * (@playa-os/shared/playa, PLA-848) — one validated fetch + 1h cache across the
 * platform. Re-exported so existing member-portal consumers keep their imports.
 */
export type { PlayaArt, PlayaEvent } from "@playa-os/shared/playa";

export async function getPlayaEvents(): Promise<PlayaEvent[]> {
  return fetchPlayaEvents();
}

export async function getPlayaArt(): Promise<PlayaArt[]> {
  return fetchPlayaArt();
}

// Search events by keyword (title, description, hosting camp).
export async function searchPlayaEvents(query: string): Promise<PlayaEvent[]> {
  const events = await getPlayaEvents();
  const searchLower = query.toLowerCase();

  return events.filter(
    (event) =>
      event.title.toLowerCase().includes(searchLower) ||
      event.description?.toLowerCase().includes(searchLower) ||
      event.hosted_by_camp?.toLowerCase().includes(searchLower),
  );
}

// Filter events by type label (event_type is an object: { label, abbr }).
export async function filterPlayaEventsByType(eventType: string): Promise<PlayaEvent[]> {
  const events = await getPlayaEvents();
  return events.filter((event) => event.event_type?.label === eventType);
}
