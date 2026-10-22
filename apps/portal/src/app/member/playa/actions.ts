"use server";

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
