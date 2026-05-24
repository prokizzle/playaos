"use server";

import { invalidate } from "@playa-os/portal-infra/cache";
import { ActionError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import type { Result } from "@playa-os/portal-infra/errors/result";
import type { Block } from "@playaos/ui-kit";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";

import { requireAdminContext } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { pageBlocks } from "@/lib/drizzle/schema/schema";

const blockSchema = z.object({
  id: z.string().min(1),
  kind: z.string().min(1),
  props: z.record(z.string(), z.unknown()),
});

const saveBlocksSchema = z.object({
  pageId: z.string().min(1),
  blocks: z.array(blockSchema),
});

/** Restricted to global rows; org-scoped page edits live in the portal. */
export async function saveBlocks(pageId: string, blocks: ReadonlyArray<Block>): Promise<Result<{ updatedAt: string }>> {
  return withErrorHandling(
    async () => {
      const ctx = await requireAdminContext();
      const result = saveBlocksSchema.safeParse({ pageId, blocks });
      if (!result.success) {
        throw new ValidationError(result.error.issues[0]?.message ?? "Invalid input");
      }
      const parsed = result.data;

      const updated = await db
        .update(pageBlocks)
        .set({
          blocks: parsed.blocks as unknown,
          updatedBy: ctx.profileId,
          updatedAt: new Date().toISOString(),
        })
        .where(and(eq(pageBlocks.pageId, parsed.pageId), isNull(pageBlocks.orgId)))
        .returning({ updatedAt: pageBlocks.updatedAt });

      const row = updated[0];
      if (!row) {
        throw new ActionError(`Page not found: ${parsed.pageId}`, "NOT_FOUND");
      }

      invalidate.marketingPagesEdit(parsed.pageId);
      return { updatedAt: row.updatedAt };
    },
    { action: "marketing.pages.saveBlocks", extra: { pageId } },
  );
}

export async function publishPage(pageId: string): Promise<Result<{ deploymentId: string }>> {
  return withErrorHandling(
    async () => {
      await requireAdminContext();

      const hookUrl = process.env.VERCEL_MARKETING_DEPLOY_HOOK;
      if (!hookUrl) {
        throw new ActionError("VERCEL_MARKETING_DEPLOY_HOOK not configured", "UNKNOWN");
      }
      try {
        new URL(hookUrl);
      } catch {
        throw new ActionError("VERCEL_MARKETING_DEPLOY_HOOK is not a valid URL", "UNKNOWN");
      }

      // The hook URL is a sensitive credential; native fetch / URL-parse errors
      // can echo it in their messages and reach our error logger. Catch network
      // failures and surface a sanitized message instead.
      let res: Response;
      try {
        res = await fetch(hookUrl, { method: "POST", signal: AbortSignal.timeout(10_000) });
      } catch {
        throw new ActionError("Deploy hook request failed", "UNKNOWN");
      }
      if (!res.ok) {
        throw new ActionError(`Deploy hook returned HTTP ${res.status}`, "UNKNOWN");
      }

      let body: { job?: { id?: string } };
      try {
        body = (await res.json()) as { job?: { id?: string } };
      } catch {
        throw new ActionError("Deploy hook returned malformed JSON", "UNKNOWN");
      }
      const deploymentId = body.job?.id;
      if (!deploymentId) {
        throw new ActionError("Deploy hook returned no job id", "UNKNOWN");
      }

      return { deploymentId };
    },
    { action: "marketing.pages.publishPage", extra: { pageId } },
  );
}
