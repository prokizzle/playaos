"use server";

import { and, eq, ilike, or, sql } from "drizzle-orm";

import { requireAdminContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import { db } from "@/lib/drizzle";
import { documents } from "@/lib/drizzle/schema/schema";
import { type Result, ValidationError, withErrorHandling } from "@/lib/errors";
import { getActiveYear } from "@/lib/queries/active-year";
import { type WaiverContent, waiverContentSchema } from "@/lib/waivers/types";

interface PublishWaiverInput {
  content: WaiverContent;
}

interface PublishWaiverResult {
  id: string;
  version: number;
}

export function publishWaiver(input: PublishWaiverInput): Promise<Result<PublishWaiverResult>> {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();
      const parsed = waiverContentSchema.safeParse(input.content);
      if (!parsed.success) {
        throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid waiver content");
      }

      const content = parsed.data;
      const activeYear = await getActiveYear(orgId);
      if (!activeYear) {
        throw new ValidationError("No active year configured for this organization");
      }
      const year = activeYear.year;
      const waiverDocumentScope = and(
        eq(documents.orgId, orgId),
        eq(documents.year, year),
        or(
          eq(documents.documentType, "waiver"),
          and(eq(documents.documentType, "required"), ilike(documents.name, "%waiver%")),
        ),
      );

      const inserted = await db.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`waiver:${orgId}:${year}`}, 0))`);
        await tx
          .update(documents)
          .set({ isActive: false })
          .where(and(waiverDocumentScope, eq(documents.isActive, true)));

        const [versionRow] = await tx
          .select({ next: sql<number>`coalesce(max(${documents.version}) + 1, 1)` })
          .from(documents)
          .where(waiverDocumentScope);

        const nextVersion = versionRow?.next ?? 1;
        const [row] = await tx
          .insert(documents)
          .values({
            orgId,
            name: content.title,
            documentType: "waiver",
            year,
            isActive: true,
            content,
            source: "generated",
            version: nextVersion,
            requiresEsignature: true,
          })
          .returning({ id: documents.id, version: documents.version });

        if (!row) {
          throw new ValidationError("Failed to publish waiver");
        }
        return row;
      });

      invalidate.documents(orgId);
      return inserted;
    },
    { action: "publishWaiver" },
  );
}
