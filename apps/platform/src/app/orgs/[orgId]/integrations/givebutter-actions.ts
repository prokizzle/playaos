"use server";

import { revalidatePath } from "next/cache";

import { connectGivebutterIntegration } from "@playa-os/portal-data/givebutter/connect";

import { requireOrgAccess, requirePlatformUser } from "@/lib/platform-auth";

import {
  disconnectGivebutter,
  type GivebutterStatus,
  getGivebutterStatus,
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
  input: { apiKey: string; widgetAccountId: string },
): Promise<ActionResult> {
  if (!(await authorize(orgId))) return { success: false, error: "not_authorized" };
  const apiKey = input.apiKey.trim();
  const widgetAccountId = input.widgetAccountId.trim();
  if (!apiKey) {
    return { success: false, error: "API key is required." };
  }
  if (!widgetAccountId) {
    return { success: false, error: "Givebutter Widget Account ID is required." };
  }
  try {
    // Provision the webhook via the Givebutter API and store the returned signing
    // secret — the admin no longer pastes a webhook secret (PLA-766).
    await connectGivebutterIntegration({ orgId, apiKey, widgetAccountId });
    revalidatePath(`/orgs/${orgId}/integrations`);
    return { success: true };
  } catch (error) {
    // Log the real cause (Givebutter API error, DB failure, etc.) — the user-facing
    // message is intentionally generic except the actionable no-subdomain case.
    // biome-ignore lint/suspicious/noConsole: tagged server-side ops observability (Vercel runtime logs).
    console.error("[platform][givebutter-connect]", { orgId, error });
    const message =
      error instanceof Error && error.message.includes("no subdomain")
        ? error.message
        : "Could not connect to Givebutter. Verify the API key and try again.";
    return { success: false, error: message };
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
