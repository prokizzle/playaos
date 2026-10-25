"use server";
import * as Sentry from "@sentry/nextjs";
import { z } from "zod";
import { getSession } from "@/lib/playaos/session";
import { getApplication } from "@/lib/playaos/application";
import { BRC_TRIAGE_TAGS } from "@/lib/playaos/annotation-tags";

export async function saveApplicationAnnotation(
  applicationId: string,
  kind: "notes" | "tags" | "scores",
  payload: unknown,
) {
  try {
    const ctx = await getSession();
    if (!ctx) return { ok: false as const, error: "Administrator access required. Sign in again." };
    const id = z.string().uuid().parse(applicationId);
    const tab = z.enum(["notes", "tags", "scores"]).parse(kind);
    const application = await getApplication(ctx, id);
    if (!application || !application.workflowCapabilities?.annotations[tab])
      return { ok: false as const, error: "Annotations are unavailable. Reload to check current permissions." };
    if (tab === "notes") {
      const body = z.string().trim().min(1).max(2000).parse(payload);
      const note = await ctx.client.admin.applications.addNote(id, { body });
      if (note.authorId !== ctx.claims.profileId) throw new Error("Note author does not match the acting profile.");
    } else if (tab === "tags") {
      const tags = z
        .array(
          z
            .string()
            .refine(
              (tag) => (BRC_TRIAGE_TAGS as readonly string[]).includes(tag) || application.tags.includes(tag),
              "Unknown tag",
            ),
        )
        .max(100)
        .parse(payload);
      await ctx.client.admin.applications.setTags(id, { tags: [...new Set(tags)] });
    } else {
      const value = z.number().int().min(1).max(5).parse(payload);
      const score = await ctx.client.admin.applications.setScore(id, { value });
      if (score.adminId !== ctx.claims.profileId) throw new Error("Score author does not match the acting profile.");
    }
    return { ok: true as const };
  } catch (error) {
    if (error instanceof z.ZodError)
      return { ok: false as const, error: "Check the annotation details and try again." };
    Sentry.captureException(error, { tags: { kind: "playaos", op: "admin-application-annotation" } });
    return { ok: false as const, error: "Could not confirm this annotation. Reload before trying again." };
  }
}
