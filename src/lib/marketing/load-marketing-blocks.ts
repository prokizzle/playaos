import type { Block } from "@playaos/ui-kit";

import { getMarketingAppUrl } from "@/lib/marketing/app-url";
import { loadPageBlocks, resolveBlockAppUrls } from "@/lib/marketing/page-blocks";

export async function loadMarketingPageBlocks(
  pageId: string,
  fallback: ReadonlyArray<Block>,
): Promise<ReadonlyArray<Block>> {
  const appUrl = getMarketingAppUrl();
  const fetched = await loadPageBlocks(pageId);
  return resolveBlockAppUrls(fetched ?? fallback, appUrl);
}
