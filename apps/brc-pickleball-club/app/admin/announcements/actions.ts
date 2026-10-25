"use server";
import { z } from "zod";
import { ApiClientError } from "@playaos/api-client";
import * as Sentry from "@sentry/nextjs";
import { requireOperationsAdmin } from "@/lib/playaos/admin-operations";
import { readMemberCamp } from "@/lib/playaos/member-context";
import type { AnnounceResult } from "./form-state";

export async function sendAnnouncement(_prev: AnnounceResult, formData: FormData): Promise<AnnounceResult> {
  let dispatched = false;
  let dryRun = false;
  try {
    const ctx = await requireOperationsAdmin();
    await readMemberCamp(ctx);
    const data = z
      .object({
        subject: z.string().trim().min(1).max(200),
        body: z.string().trim().min(1).max(100000),
        role: z.string().max(100),
        status: z.string().max(100),
        dryRun: z.boolean(),
      })
      .strict()
      .parse({
        subject: formData.get("subject"),
        body: formData.get("body"),
        role: formData.get("roleFilter") ?? "",
        status: formData.get("statusFilter") ?? "",
        dryRun: formData.get("dryRun") === "on",
      });
    const filters = { ...(data.role ? { role: data.role } : {}), ...(data.status ? { status: data.status } : {}) };
    dryRun = data.dryRun;
    dispatched = true;
    const response = await ctx.client.admin.announcements.send({
      subject: data.subject,
      body: data.body,
      filters,
      dryRun: data.dryRun,
    });
    if (!data.dryRun && response.sent < response.recipients.length)
      return {
        status: "partial",
        sent: response.sent,
        total: response.recipients.length,
      };
    return { status: "success", sent: response.sent, dryRun: data.dryRun, recipients: response.recipients };
  } catch (error) {
    if (error instanceof z.ZodError)
      return { status: "error", reason: "Enter a subject and message within the supported length limits." };
    Sentry.captureException(error, { tags: { kind: "playaos", op: "announcements-send" } });
    if (dispatched && !dryRun && (!(error instanceof ApiClientError) || error.status >= 500 || error.status === 408))
      return { status: "unconfirmed" };
    return {
      status: "error",
      reason:
        error instanceof ApiClientError && error.status === 503
          ? "Email delivery is unavailable or not configured. Contact your camp organizers."
          : "Could not send. Check your admin access and try again.",
    };
  }
}
