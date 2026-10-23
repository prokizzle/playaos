import type { MemberDevice, PlayaOSClient } from "@playaos/api-client";

import { createServiceClient } from "@/lib/supabase/server";

import { type PlayaosBackend, resolveBackend } from "../flag";

export interface DeviceRegistration {
  token: string;
  platform: "ios" | "android";
  environment: "sandbox" | "production";
}

export interface DevicesDomain {
  list(userId: string): Promise<MemberDevice[]>;
  register(userId: string, input: DeviceRegistration): Promise<{ id: string; registered: boolean }>;
  unregister(userId: string, token: string): Promise<{ unregistered: boolean }>;
}

/** userId comes from authenticated request, never from the request body. REST pins identity to the member token. */
export function buildDevicesDomain(
  getClient: () => PlayaOSClient,
  backend: PlayaosBackend = resolveBackend("devices"),
): DevicesDomain {
  if (backend === "playaos") {
    return {
      list: () => getClient().members.listDevices(),
      register: (_userId, input) => getClient().members.registerDevice(input),
      unregister: (_userId, token) => getClient().members.deleteDevice({ token }),
    };
  }
  return {
    async list(userId) {
      const { data, error } = await createServiceClient()
        .from("device_tokens")
        .select("id, token, platform, environment, is_active, created_at, updated_at")
        .eq("user_id", userId)
        .eq("is_active", true)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []).map((row) => ({
        id: row.id,
        token: row.token,
        platform: row.platform,
        environment: row.environment,
        isActive: row.is_active,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }));
    },
    async register(userId, input) {
      const { data, error } = await createServiceClient()
        .from("device_tokens")
        .upsert({ user_id: userId, ...input, is_active: true }, { onConflict: "user_id,token" })
        .select("id")
        .single();
      if (error) throw error;
      return { id: data.id, registered: true };
    },
    async unregister(userId, token) {
      const { error } = await createServiceClient()
        .from("device_tokens")
        .update({ is_active: false })
        .eq("user_id", userId)
        .eq("token", token);
      if (error) throw error;
      return { unregistered: true };
    },
  };
}
