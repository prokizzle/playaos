import { logInfo } from "@/lib/errors/logger";
import { createServiceClient } from "@/lib/supabase/server";
import type { Json } from "@/types/database";

import { GivebutterClient } from "./client";
import type { GbCampaign, GbCampaignItem } from "./schemas";

interface PaginatedResult<T> {
  data: T[];
  meta: {
    current_page: number;
    last_page: number;
  };
}

export async function syncGivebutterCatalog(): Promise<{
  campaigns: { upserted: number };
  items: { upserted: number };
}> {
  const client = new GivebutterClient({ readonly: true });
  const admin = createServiceClient();

  const campaigns: GbCampaign[] = await walkAll((page) => client.listCampaigns({ page }));
  const items: GbCampaignItem[] = [];

  for (const campaign of campaigns) {
    const campaignItems = await walkAll((page) => client.listCampaignTicketItems(campaign.id, { page }));
    items.push(...campaignItems);
  }

  const { error } = await admin.rpc("sync_givebutter_catalog_txn", {
    campaigns_json: toJson(campaigns),
    items_json: toJson(items),
  });
  if (error) throw new Error(`sync_givebutter_catalog_txn failed: ${error.message}`);

  logInfo("syncGivebutterCatalog complete", {
    action: "syncGivebutterCatalog",
    extra: { campaigns: campaigns.length, items: items.length },
  });

  return { campaigns: { upserted: campaigns.length }, items: { upserted: items.length } };
}

function toJson(value: unknown): Json {
  return value as Json;
}

async function walkAll<T>(fetcher: (page: number) => Promise<PaginatedResult<T>>): Promise<T[]> {
  const out: T[] = [];
  let page = 1;

  while (true) {
    const { data, meta } = await fetcher(page);
    out.push(...data);
    if (meta.current_page >= meta.last_page) break;
    page++;
  }

  return out;
}
