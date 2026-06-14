import type { ApiKeyScope } from "@playa-os/db";

export const PUBLIC_CHANNELS = ["heartbeat", "dues.updates", "members.joined", "applications.submitted"] as const;
export type PublicChannel = (typeof PUBLIC_CHANNELS)[number];

const CHANNEL_SCOPES: Record<PublicChannel, ApiKeyScope | null> = {
  heartbeat: null,
  "dues.updates": "dues:read",
  "members.joined": "members:read",
  "applications.submitted": "applications:read",
};

export function selectRequiredChannelScope(channel: PublicChannel): ApiKeyScope | null {
  return CHANNEL_SCOPES[channel];
}
