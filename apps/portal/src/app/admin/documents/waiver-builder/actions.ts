"use server";

import { dbAdmin } from "@playa-os/db/client";
import { documents } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { type WaiverContent, waiverContentSchema } from "@playa-os/portal-data/waivers/types";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import type { Result } from "@playa-os/portal-infra/errors/result";
import { and, eq, ilike, or, sql } from "drizzle-orm";

import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import { resolveRenderedAdminEvent } from "@/lib/request-event-context";

interface PublishWaiverInput {
  content: WaiverContent;
}

interface PublishWaiverResult {
  id: string;
  version: number;
}

export async function publishWaiver(
  renderedEventId: string | null,
  input: PublishWaiverInput,
): Promise<Result<PublishWaiverResult>> {
  return withErrorHandling(
    async () => {
      const context = await requireAdminContext();
      const { orgId } = context;
      const selectedEvent = await resolveRenderedAdminEvent(
        delegatedScopeActor(context, true),
        renderedEventId,
        "manage",
      );
      if (!selectedEvent) throw new ValidationError("Select an event before publishing a waiver.");
      const year = selectedEvent.startDate ? Number(selectedEvent.startDate.slice(0, 4)) : new Date().getFullYear();
      const parsed = waiverContentSchema.safeParse(input.content);
      if (!parsed.success) {
        throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid waiver content");
      }

      const content = parsed.data;
      const waiverDocumentScope = and(
        eq(documents.orgId, orgId),
        eq(documents.eventId, selectedEvent.id),
        or(
          eq(documents.documentType, "waiver"),
          and(eq(documents.documentType, "required"), ilike(documents.name, "%waiver%")),
        ),
      );

      const inserted = await dbAdmin.transaction(async (tx) => {
        const scopeKey = selectedEvent.id;
        await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`waiver:${orgId}:${scopeKey}`}, 0))`);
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
            eventId: selectedEvent.id,
            year,
            isActive: true,
            publishedAt: new Date().toISOString(),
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
