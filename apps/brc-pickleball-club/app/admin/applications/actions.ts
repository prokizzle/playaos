"use server";

import { ApiClientError, type ApplicationWorkflowInput, type ApplicationAdmin } from "@playaos/api-client";
import * as Sentry from "@sentry/nextjs";
import { z } from "zod";
import { getSession } from "@/lib/playaos/session";
import type { BrcAdminContext } from "@/lib/playaos/admin-context";
import { listApplications, type ApplicationFilters } from "@/lib/playaos/applications";
import { getApplication } from "@/lib/playaos/application";

class ApplicationActionUnavailable extends Error {}
const idSchema = z.string().uuid();
const filtersSchema = z
  .object({
    status: z
      .enum([
        "draft",
        "pending",
        "invite_sent",
        "interview_scheduled",
        "interviewed",
        "approved",
        "rejected",
        "waitlisted",
        "spam",
      ])
      .optional(),
    q: z.string().max(200).optional(),
    virginBurner: z.enum(["true", "false"]).optional(),
    hasReferral: z.enum(["true", "false"]).optional(),
  })
  .strict();
async function guarded<T>(operation: (ctx: BrcAdminContext) => Promise<T>) {
  try {
    const ctx = await getSession();
    if (!ctx) return { ok: false as const, error: "Administrator access required. Sign in again." };
    return { ok: true as const, value: await operation(ctx) };
  } catch (error) {
    if (error instanceof ApplicationActionUnavailable) return { ok: false as const, error: error.message };
    if (error instanceof z.ZodError)
      return { ok: false as const, error: "Check the application details and try again." };
    Sentry.captureException(error, { tags: { kind: "playaos", op: "admin-applications" } });
    return {
      ok: false as const,
      error:
        error instanceof ApiClientError && error.status >= 400 && error.status < 500
          ? "This application operation is unavailable. Reload before trying again."
          : "Application information is unavailable. Reload and try again.",
    };
  }
}
export async function loadApplicationQueue(filters: ApplicationFilters = {}) {
  return guarded((ctx) => listApplications(ctx, filtersSchema.parse(filters)));
}
export async function loadApplicationRecord(id: string) {
  return guarded(async (ctx) => {
    const application = await getApplication(ctx, idSchema.parse(id));
    if (!application) throw new ApplicationActionUnavailable("Application not found in the current camp year.");
    const [annotations, activity] = await Promise.all([
      ctx.client.admin.applications.getAnnotations(application.id),
      ctx.client.admin.applications.activity(application.id),
    ]);
    return { application, annotations, activity: activity.data };
  });
}
async function target(ctx: BrcAdminContext, id: string): Promise<ApplicationAdmin> {
  const application = await getApplication(ctx, idSchema.parse(id));
  if (!application) throw new ApplicationActionUnavailable("Application not found in the current camp year.");
  return application;
}
export async function runApplicationWorkflow(id: string, input: ApplicationWorkflowInput) {
  return guarded(async (ctx) => {
    const parsed = z
      .discriminatedUnion("action", [
        z.object({ action: z.literal("invite") }).strict(),
        z
          .object({
            action: z.literal("transition"),
            to: z.enum(["approved", "rejected", "waitlisted", "interviewed"]),
            reason: z.string().trim().max(2000).optional(),
          })
          .strict(),
        z.object({ action: z.literal("interview_note"), note: z.string().trim().min(1).max(2000) }).strict(),
      ])
      .parse(input);
    const application = await target(ctx, id);
    const caps = application.workflowCapabilities;
    const allowed =
      parsed.action === "invite"
        ? caps?.invite.enabled
        : parsed.action === "interview_note"
          ? caps?.interviewNote.enabled
          : caps?.transitions.some((item) => item.to === parsed.to && item.enabled);
    if (!allowed)
      throw new ApplicationActionUnavailable("This action is unavailable. Reload to check current permissions.");
    if (parsed.action === "transition" && parsed.to === "rejected" && !parsed.reason)
      throw new ApplicationActionUnavailable("A rejection reason is required.");
    const receipt = await ctx.client.admin.applications.workflow(application.id, parsed);
    if (receipt.applicationId !== application.id)
      throw new Error("Application receipt does not match the selected record.");
  });
}
export async function backfillFromSheetdb(): Promise<void> {
  const ctx = await getSession();
  if (!ctx) throw new Error("Administrator access required.");
  throw new Error("Legacy application import is unavailable until the supported submission migration is configured.");
}
