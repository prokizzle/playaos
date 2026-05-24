import { PageCanvas } from "@/components/marketing/page-canvas";
import { getMarketingAppUrl } from "@/lib/marketing/app-url";
import { homeFallbackBlocks } from "@/lib/marketing/fallback-blocks";
import { loadMarketingPageBlocks } from "@/lib/marketing/load-marketing-blocks";
import { marketingMetadata } from "@/lib/marketing/metadata";

export const metadata = marketingMetadata(
  "PlayaOS - Camp Management, Simplified",
  "PlayaOS is the all-in-one platform for running your camp. Manage members, applications, shelters, shifts, payments, and kitchen operations from a single dashboard.",
);

export default async function MarketingHomePage() {
  const appUrl = getMarketingAppUrl();
  const blocks = await loadMarketingPageBlocks("home", homeFallbackBlocks(appUrl));

  return <PageCanvas blocks={blocks} />;
}
