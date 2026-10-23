// app/admin/announcements/actions.ts
"use server";

import * as Sentry from "@sentry/nextjs";
import { getSession } from "@/lib/playaos/session";
import { playaos } from "@/lib/playaos/client";
import type { AnnounceResult } from "./form-state";

export async function sendAnnouncement(
  _prev: AnnounceResult,
  formData: FormData,
): Promise<AnnounceResult> {
  const ctx = await getSession();
  if (!ctx) return { status: "error", reason: "Unauthorized" };

  const subject = String(formData.get("subject") ?? "").trim();
  const body = String(formData.get("body") ?? "").trim();
  const dryRun = formData.get("dryRun") === "on";
  const roleFilter = String(formData.get("roleFilter") ?? "").trim() || undefined;
  const statusFilter = String(formData.get("statusFilter") ?? "").trim() || undefined;

  if (!subject) return { status: "error", reason: "Subject is required." };
  if (!body) return { status: "error", reason: "Body is required." };

  const filters: Record<string, string> | undefined =
    roleFilter || statusFilter ? {} : undefined;
  if (filters) {
    if (roleFilter) filters.role = roleFilter;
    if (statusFilter) filters.status = statusFilter;
  }

  try {
    const res = await playaos.admin.announcements.send(
      { subject, body, filters, dryRun },
      { accessToken: ctx.session.accessToken },
    );
    return {
      status: "success",
      sent: res.sent,
      dryRun,
      recipients: res.recipients ?? [],
    };
  } catch (err) {
    Sentry.captureException(err, {
      tags: { kind: "playaos", op: "announcements-send" },
    });
    return { status: "error", reason: "Could not send. Please try again." };
  }
}
