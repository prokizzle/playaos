import { notFound } from "next/navigation";

import type { Block } from "@playaos/ui-kit";
import { and, eq, isNull } from "drizzle-orm";

import { requireAdminContext } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { pageBlocks } from "@/lib/drizzle/schema/schema";

import { publishPage, saveBlocks } from "./actions";
import { Editor } from "./editor";

interface Props {
  readonly params: Promise<{ pageId: string }>;
}

/** Restricted to global rows; the page_blocks check constraint forbids `/` in their pageId. */
export default async function MarketingPageEditPage({ params }: Props) {
  const [, { pageId }] = await Promise.all([requireAdminContext(), params]);
  const [row] = await db
    .select({ blocks: pageBlocks.blocks })
    .from(pageBlocks)
    .where(and(eq(pageBlocks.pageId, pageId), isNull(pageBlocks.orgId)))
    .limit(1);
  if (!row) notFound();

  // jsonb column types as `unknown`; saveBlocks validates writes, so trust on read.
  const initialBlocks = row.blocks as ReadonlyArray<Block>;

  return <Editor pageId={pageId} initialBlocks={initialBlocks} actions={{ saveBlocks, publishPage }} />;
}
