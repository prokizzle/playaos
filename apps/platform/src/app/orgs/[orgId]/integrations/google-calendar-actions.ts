"use server";

import { revalidatePath } from "next/cache";

import { dbAdmin, orgGoogleConnections } from "@playa-os/db";
import { listCalendars } from "@playa-os/portal-data/google/calendar";
import {
  deleteOrgGoogleConnection,
  getOrgGoogleConnection,
  getValidOrgGoogleAccessToken,
} from "@playa-os/portal-data/google/tokens";
import { eq } from "drizzle-orm";

import { requireOrgAccess, requirePlatformUser } from "@/lib/platform-auth";

type ActionResult = { success: true } | { success: false; error: "unauthorized" | "failed" };

/** Owner OR super_admin of the target org (reuses requireOrgAccess from the org-admins plan). */
async function authorize(orgId: string): Promise<boolean> {
  const user = await requirePlatformUser();
  return Boolean(await requireOrgAccess(orgId, user.id));
}

export async function pickOrgCampCalendar(
  orgId: string,
  calendarId: string,
  calendarName: string,
): Promise<ActionResult> {
  if (!(await authorize(orgId))) return { success: false, error: "unauthorized" };

  try {
    // A calendar can only be picked once a connection exists; a bare UPDATE
    // silently succeeds on 0 rows, so guard on the connection first.
    const connection = await getOrgGoogleConnection(orgId);
    if (!connection) return { success: false, error: "failed" };

    await dbAdmin
      .update(orgGoogleConnections)
      .set({ calendarId, calendarName, updatedAt: new Date().toISOString() })
      .where(eq(orgGoogleConnections.orgId, orgId));
  } catch {
    return { success: false, error: "failed" };
  }

  revalidatePath(`/orgs/${orgId}/integrations`);
  return { success: true };
}

export async function disconnectOrgGoogle(orgId: string): Promise<ActionResult> {
  if (!(await authorize(orgId))) return { success: false, error: "unauthorized" };

  try {
    await deleteOrgGoogleConnection(orgId);
  } catch {
    return { success: false, error: "failed" };
  }

  revalidatePath(`/orgs/${orgId}/integrations`);
  return { success: true };
}

export async function listOrgWritableCalendars(
  orgId: string,
): Promise<
  | { success: true; calendars: Awaited<ReturnType<typeof listCalendars>> }
  | { success: false; error: "unauthorized" | "failed" }
> {
  if (!(await authorize(orgId))) return { success: false, error: "unauthorized" };

  try {
    const accessToken = await getValidOrgGoogleAccessToken(orgId);
    const calendars = await listCalendars(accessToken);
    return { success: true, calendars };
  } catch {
    return { success: false, error: "failed" };
  }
}
