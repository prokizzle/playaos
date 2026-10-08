import { logError } from "@playa-os/portal-infra/errors/logger";
import { render } from "react-email";
import type { Resend } from "resend";

import { EMAIL_PREVIEW_TEMPLATES } from "./preview-config";
import { EMAIL_PREVIEW_METADATA } from "./preview-metadata";
import { enqueueResend, getResend } from "./resend-client";

export interface SyncResult {
  /** Resend template ID (UUID) */
  id: string;
  /** Display name in Resend (e.g., "[PlayaOS] Application Received") */
  name: string;
  /** The preview metadata ID (e.g., "application_received") */
  previewId: string;
  action: "created" | "updated";
}

/**
 * Render each email template to HTML and upsert to Resend's Templates API.
 * Templates are matched by name (prefixed with "[PlayaOS]") — new ones are
 * created, existing ones are updated in place.
 */
export async function syncTemplatesToResend(options?: {
  resend: Resend;
  prefix: string;
  orgId: string;
}): Promise<SyncResult[]> {
  const resend = options?.resend ?? getResend();

  // Fetch all existing Resend templates in one call (we have <100)
  const { data: existing, error: listError } = await enqueueResend(() => resend.templates.list({ limit: 100 }));
  if (listError) {
    throw new Error(`Failed to list Resend templates: ${listError.message}`);
  }

  const existingByName = new Map((existing?.data ?? []).map((t) => [t.name, t.id]));

  const results: SyncResult[] = [];
  // Base content is per camp, not per template — load it once rather than once per render.
  const { fetchEmailBaseContent } = await import("./email-content");
  const baseContent = options ? await fetchEmailBaseContent("published", options.orgId) : undefined;

  for (const template of EMAIL_PREVIEW_TEMPLATES) {
    const meta = EMAIL_PREVIEW_METADATA.find((m) => m.id === template.id);
    if (!meta) continue;

    // This syncs the whole deployment's template library into one shared Resend account —
    // there's no orgId in scope to brand the prefix per-camp (PLA-1101).
    const name = `${options?.prefix ?? "[PlayaOS]"} ${meta.name}`;
    const html = await render(template.getElement(baseContent ? { baseContent } : undefined));
    const existingId = existingByName.get(name);

    if (existingId) {
      const { error: updateError } = await enqueueResend(() => resend.templates.update(existingId, { html, name }));
      if (updateError) {
        logError(updateError.message, { action: "syncTemplates.update", extra: { templateId: existingId, name } });
        continue;
      }
      results.push({ id: existingId, name, previewId: template.id, action: "updated" });
    } else {
      const { data, error: createError } = await enqueueResend(() => resend.templates.create({ name, html }));
      if (createError || !data?.id) {
        logError(createError?.message ?? "No template ID returned", {
          action: "syncTemplates.create",
          extra: { name },
        });
        continue;
      }
      results.push({ id: data.id, name, previewId: template.id, action: "created" });
    }
  }

  return results;
}
