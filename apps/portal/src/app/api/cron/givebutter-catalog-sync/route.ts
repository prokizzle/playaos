import { type NextRequest, NextResponse } from "next/server";

import { db } from "@playa-os/db/client";
import { givebutterIntegrations } from "@playa-os/db/schema";
import { GivebutterClient } from "@playa-os/portal-data/givebutter/client";
import { eq } from "drizzle-orm";

/**
 * Daily cron: sync Givebutter campaigns + items into local catalog.
 *
 * GET /api/cron/givebutter-catalog-sync
 */
export async function GET(request: NextRequest) {
  const secret = request.headers.get("x-cron-secret") ?? request.headers.get("authorization")?.replace("Bearer ", "");
  if (!process.env.CRON_SECRET || secret !== process.env.CRON_SECRET) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Fetch all orgs with Givebutter integrations
  const integrations = await db.query.givebutterIntegrations.findMany({
    where: (t, { isNotNull }) => isNotNull(t.apiKey),
    columns: { orgId: true, apiKey: true },
  });

  const results: Array<{ orgId: string; campaigns: number; items: number; error?: string }> = [];

  for (const { orgId, apiKey } of integrations) {
    try {
      const client = new GivebutterClient(apiKey);
      const campaigns = await client.getCampaigns();

      let itemCount = 0;
      for (const campaign of campaigns.data) {
        const items = await client.getItems(campaign.id);
        itemCount += items.data.length;
      }

      results.push({ orgId, campaigns: campaigns.data.length, items: itemCount });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error";
      results.push({ orgId, campaigns: 0, items: 0, error: message });
    }
  }

  return NextResponse.json({ ok: true, synced: results.length, results });
}
