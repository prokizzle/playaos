"use server";

import { revalidatePath } from "next/cache";

import { requireOrgAccess, requirePlatformUser } from "@/lib/platform-auth";

import {
  disconnectGivebutter,
  type GivebutterStatus,
  getGivebutterStatus,
  saveGivebutter,
  setGivebutterActive,
} from "./givebutter-data";

export type ActionResult = { success: true } | { success: false; error: string };

async function authorize(orgId: string): Promise<boolean> {
  const user = await requirePlatformUser();
  return Boolean(await requireOrgAccess(orgId, user.id));
}

export async function getGivebutterStatusAction(
  orgId: string,
): Promise<GivebutterStatus | { error: "not_authorized" }> {
  if (!(await authorize(orgId))) return { error: "not_authorized" };
  return getGivebutterStatus(orgId);
}

export async function saveGivebutterAction(
  orgId: string,
  input: { apiKey: string; webhookSecret: string },
): Promise<ActionResult> {
  if (!(await authorize(orgId))) return { success: false, error: "not_authorized" };
  const apiKey = input.apiKey.trim();
  const webhookSecret = input.webhookSecret.trim();
  if (!apiKey || !webhookSecret) {
    return { success: false, error: "API key and webhook secret are both required." };
  }
  try {
    await saveGivebutter(orgId, apiKey, webhookSecret);
    revalidatePath(`/orgs/${orgId}/integrations`);
    return { success: true };
  } catch {
    return { success: false, error: "Failed to save Givebutter credentials. Please try again." };
  }
}

export async function setGivebutterActiveAction(orgId: string, isActive: boolean): Promise<ActionResult> {
  if (!(await authorize(orgId))) return { success: false, error: "not_authorized" };
  try {
    await setGivebutterActive(orgId, isActive);
    revalidatePath(`/orgs/${orgId}/integrations`);
    return { success: true };
  } catch {
    return { success: false, error: "Failed to update Givebutter status. Please try again." };
  }
}

export async function disconnectGivebutterAction(orgId: string): Promise<ActionResult> {
  if (!(await authorize(orgId))) return { success: false, error: "not_authorized" };
  try {
    await disconnectGivebutter(orgId);
    revalidatePath(`/orgs/${orgId}/integrations`);
    return { success: true };
  } catch {
    return { success: false, error: "Failed to disconnect Givebutter. Please try again." };
  }
}
