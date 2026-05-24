import { MarketingNotFound } from "@/components/marketing/marketing-not-found";
import { marketingMetadata } from "@/lib/marketing/metadata";

export const metadata = marketingMetadata("Page Not Found - PlayaOS", "The page you are looking for does not exist.");

export default function MarketingSegmentNotFound() {
  return <MarketingNotFound />;
}
