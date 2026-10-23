"use server";

import type { EmailPreviewId } from "@/lib/email/preview-metadata";
import { withErrorHandling } from "@/lib/errors/handler";
import type { FilterCriteria } from "@/lib/playaos/domains/communications-inputs";
import { requirePlayaosAdmin } from "@/lib/playaos/request";

export type { FilterCriteria } from "@/lib/playaos/domains/communications-inputs";
export type { BroadcastMember, BroadcastTag, CmsPreviewResult } from "@/lib/playaos/domains/communications-legacy";

export async function getFilteredRecipients(criteria: FilterCriteria) {
  return (await requirePlayaosAdmin()).communications.getFilteredRecipients(criteria);
}
export async function getAvailableTags() {
  return (await requirePlayaosAdmin()).communications.getAvailableTags();
}
export async function searchMembers(query: string) {
  return (await requirePlayaosAdmin()).communications.searchMembers(query);
}
export async function getSegmentCounts() {
  return withErrorHandling(async () => (await requirePlayaosAdmin()).communications.getSegmentCounts(), {
    action: "getSegmentCounts",
  });
}
export async function sendBroadcast(formData: FormData) {
  try {
    return await (await requirePlayaosAdmin()).communications.sendBroadcast(formData);
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Failed to send broadcast" };
  }
}
export async function sendSegmentBroadcast(formData: FormData) {
  try {
    return await (await requirePlayaosAdmin()).communications.sendSegmentBroadcast(formData);
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Failed to send segment broadcast" };
  }
}
export async function triggerContactSync() {
  return withErrorHandling(async () => (await requirePlayaosAdmin()).communications.triggerContactSync(), {
    action: "triggerContactSync",
  });
}
export async function setupContactSync() {
  return withErrorHandling(async () => (await requirePlayaosAdmin()).communications.setupContactSync(), {
    action: "setupContactSync",
  });
}
export async function syncEmailTemplates() {
  return withErrorHandling(async () => (await requirePlayaosAdmin()).communications.syncEmailTemplates(), {
    action: "syncEmailTemplates",
  });
}
export async function getEmailPreviewHtml(templateId: EmailPreviewId): Promise<string | null> {
  return (await requirePlayaosAdmin()).communications.getEmailPreviewHtml(templateId);
}
export async function getEmailCmsPreview(templateId: EmailPreviewId) {
  return (await requirePlayaosAdmin()).communications.getEmailCmsPreview(templateId);
}
