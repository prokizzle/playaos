import { PageCanvas } from "@/components/marketing/page-canvas";
import { getMarketingAppUrl } from "@/lib/marketing/app-url";
import { pricingFallbackBlocks } from "@/lib/marketing/fallback-blocks";
import { loadMarketingPageBlocks } from "@/lib/marketing/load-marketing-blocks";
import { marketingMetadata } from "@/lib/marketing/metadata";

export const metadata = marketingMetadata(
  "Pricing - PlayaOS",
  "Simple, transparent pricing for camps of every size. Start free, upgrade when you need to.",
);

export default async function PricingPage() {
  const appUrl = getMarketingAppUrl();
  const blocks = await loadMarketingPageBlocks("pricing", pricingFallbackBlocks(appUrl));

  return <PageCanvas blocks={blocks} />;
}
