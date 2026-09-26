import type { DbSchema } from "@playa-os/db/client";
import { deviceTokens } from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, desc, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

type Db = PostgresJsDatabase<DbSchema>;

export interface MemberDevice {
  id: string;
  token: string;
  platform: string;
  environment: string;
  isActive: boolean;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface RegisterDeviceInput {
  token: string;
  platform: "ios" | "android";
  environment: "sandbox" | "production";
}

type DevicesError = { ok: false; code: "not_found" | "internal"; error: string };

function toDevice(row: {
  id: string;
  token: string;
  platform: string;
  environment: string;
  isActive: boolean;
  createdAt: string | null;
  updatedAt: string | null;
}): MemberDevice {
  return {
    id: row.id,
    token: row.token,
    platform: row.platform,
    environment: row.environment,
    isActive: row.isActive,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** Active push device tokens for the acting member (PLA-1261, gap G5). */
export async function listMemberDevices(input: {
  db: Db;
  orgId: string;
  profileId: string;
}): Promise<{ ok: true; value: MemberDevice[] } | DevicesError> {
  try {
    const rows = await input.db.query.deviceTokens.findMany({
      where: and(
        eq(deviceTokens.userId, input.profileId),
        eq(deviceTokens.isActive, true),
        eq(deviceTokens.orgId, input.orgId),
      ),
      orderBy: [desc(deviceTokens.createdAt)],
    });
    return { ok: true, value: rows.map(toDevice) };
  } catch (err) {
    logError(err, { action: "members/devices-list", extra: { orgId: input.orgId, profileId: input.profileId } });
    return { ok: false, code: "internal", error: "Failed to fetch devices" };
  }
}

/** Register (or re-activate) a device token — upsert on (userId, token). */
export async function registerMemberDevice(
  input: { db: Db; orgId: string; profileId: string } & RegisterDeviceInput,
): Promise<{ ok: true; value: { id: string } } | DevicesError> {
  const { db, orgId, profileId, token, platform, environment } = input;
  try {
    const [device] = await db
      .insert(deviceTokens)
      .values({ userId: profileId, token, platform, environment, isActive: true, orgId })
      .onConflictDoUpdate({
        target: [deviceTokens.userId, deviceTokens.token],
        set: { isActive: true, platform, environment, orgId, updatedAt: new Date().toISOString() },
      })
      .returning({ id: deviceTokens.id });
    if (!device) return { ok: false, code: "internal", error: "Failed to register device" };
    return { ok: true, value: { id: device.id } };
  } catch (err) {
    logError(err, { action: "members/devices-register", extra: { orgId, profileId } });
    return { ok: false, code: "internal", error: "Failed to register device" };
  }
}

/** Deactivate a device token (soft delete). */
export async function deleteMemberDevice(input: {
  db: Db;
  orgId: string;
  profileId: string;
  token: string;
}): Promise<{ ok: true; value: { unregistered: true } } | DevicesError> {
  const { db, orgId, profileId, token } = input;
  try {
    await db
      .update(deviceTokens)
      .set({ isActive: false, updatedAt: new Date().toISOString() })
      .where(and(eq(deviceTokens.userId, profileId), eq(deviceTokens.token, token), eq(deviceTokens.orgId, orgId)));
    return { ok: true, value: { unregistered: true } };
  } catch (err) {
    logError(err, { action: "members/devices-delete", extra: { orgId, profileId } });
    return { ok: false, code: "internal", error: "Failed to unregister device" };
  }
}
