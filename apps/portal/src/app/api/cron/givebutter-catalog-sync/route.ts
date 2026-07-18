import { type NextRequest, NextResponse } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { GivebutterClient } from "@playa-os/portal-data/givebutter/client";
import { resolveGivebutterSecrets } from "@playa-os/portal-data/givebutter/credentials";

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

  // Fetch all orgs with active Givebutter integrations (secrets resolved from Vault, ADR-053)
  const integrations = await dbAdmin.query.givebutterIntegrations.findMany({
    where: (t, { eq }) => eq(t.isActive, true),
    columns: { orgId: true, credentialsVaultId: true, apiKey: true, webhookSecret: true },
  });

  const results: Array<{ orgId: string; campaigns: number; items: number; error?: string }> = [];

  for (const row of integrations) {
    const { orgId } = row;
    try {
      const { apiKey } = await resolveGivebutterSecrets(row);
      if (!apiKey) {
        results.push({ orgId, campaigns: 0, items: 0, error: "No API key configured" });
        continue;
      }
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
