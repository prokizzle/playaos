"use server";

import { revalidatePath } from "next/cache";

import { requireOrgAccess, requirePlatformUser } from "@/lib/platform-auth";

import {
  createWebhook,
  deleteWebhook,
  listDeliveries,
  listWebhooks,
  normalizeEventFilters,
  rotateWebhookSecret,
  updateWebhook,
  validateWebhookUrl,
} from "./webhooks-data";

export type ListResult<T> = { success: true; data: T } | { success: false; error: string };
export type CreateResult = { success: true; endpoint: unknown; secret: string } | { success: false; error: string };
export type ActionResult = { success: true } | { success: false; error: string };

async function authorize(orgId: string): Promise<boolean> {
  const user = await requirePlatformUser();
  return Boolean(await requireOrgAccess(orgId, user.id));
}

export async function listWebhooksAction(orgId: string): Promise<ListResult<Awaited<ReturnType<typeof listWebhooks>>>> {
  if (!(await authorize(orgId))) return { success: false, error: "not_authorized" };
  return { success: true, data: await listWebhooks(orgId) };
}

export async function listDeliveriesAction(
  orgId: string,
  endpointId: string,
): Promise<ListResult<Awaited<ReturnType<typeof listDeliveries>>>> {
  if (!(await authorize(orgId))) return { success: false, error: "not_authorized" };
  return { success: true, data: await listDeliveries(orgId, endpointId) };
}

export async function createWebhookAction(
  orgId: string,
  input: { url: string; eventFilters: string[]; isActive?: boolean },
): Promise<CreateResult> {
  if (!(await authorize(orgId))) return { success: false, error: "not_authorized" };
  try {
    const url = validateWebhookUrl(input.url);
    const { endpoint, secret } = await createWebhook(
      orgId,
      url,
      normalizeEventFilters(input.eventFilters),
      input.isActive ?? true,
    );
    revalidatePath(`/orgs/${orgId}/integrations`);
    return { success: true, endpoint, secret };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Failed to create webhook" };
  }
}

export async function updateWebhookAction(
  orgId: string,
  input: { id: string; url: string; eventFilters: string[]; isActive: boolean },
): Promise<ActionResult> {
  if (!(await authorize(orgId))) return { success: false, error: "not_authorized" };
  try {
    await updateWebhook(
      orgId,
      input.id,
      validateWebhookUrl(input.url),
      normalizeEventFilters(input.eventFilters),
      input.isActive,
    );
    revalidatePath(`/orgs/${orgId}/integrations`);
    return { success: true };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Failed to update webhook" };
  }
}

export async function rotateWebhookSecretAction(
  orgId: string,
  id: string,
): Promise<{ success: true; secret: string } | { success: false; error: string }> {
  if (!(await authorize(orgId))) return { success: false, error: "not_authorized" };
  try {
    const secret = await rotateWebhookSecret(orgId, id);
    revalidatePath(`/orgs/${orgId}/integrations`);
    return { success: true, secret };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Failed to rotate secret" };
  }
}

export async function deleteWebhookAction(orgId: string, id: string): Promise<ActionResult> {
  if (!(await authorize(orgId))) return { success: false, error: "not_authorized" };
  try {
    await deleteWebhook(orgId, id);
    revalidatePath(`/orgs/${orgId}/integrations`);
    return { success: true };
  } catch {
    return { success: false, error: "Failed to delete webhook. Please try again." };
  }
}
