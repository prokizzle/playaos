import { ApiClientError } from "@playaos/api-client";
import { z } from "zod";

import { getPlayaosApiKey, getPlayaosApiUrl } from "../env";

export const inboxMessageSchema = z.object({
  id: z.string().uuid(),
  category: z.string(),
  title: z.string(),
  body: z.string(),
  data: z.object({ link: z.string() }).nullable(),
  sentAt: z.string().nullable(),
  createdAt: z.string(),
  readAt: z.string().nullable(),
});
const inboxPageSchema = z.object({
  notifications: z.array(inboxMessageSchema),
  total: z.number().int().nonnegative(),
  unreadCount: z.number().int().nonnegative(),
});
export type MemberInboxMessage = z.infer<typeof inboxMessageSchema>;
export type MemberInboxPage = z.infer<typeof inboxPageSchema>;

/** Temporary bridge until the ADR-107 SDK methods are published. Server-only credentials. */
export function buildMemberInboxDomain(memberToken: string) {
  async function send(path: string, notificationIds?: string[]) {
    if (!memberToken) throw new Error("Member inbox requires a member token");
    const response = await fetch(`${getPlayaosApiUrl().replace(/\/$/, "")}/api/v1${path}`, {
      method: notificationIds ? "PUT" : "GET",
      cache: "no-store",
      headers: {
        Authorization: `Bearer ${getPlayaosApiKey()}`,
        "X-PlayaOS-Member-Token": memberToken,
        ...(notificationIds ? { "Content-Type": "application/json" } : {}),
      },
      ...(notificationIds ? { body: JSON.stringify({ notificationIds }) } : {}),
    });
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const error = z.object({ error: z.string().optional(), code: z.string().optional() }).safeParse(body);
      throw new ApiClientError(
        response.status,
        error.success ? (error.data.code ?? "API_ERROR") : "API_ERROR",
        error.success ? (error.data.error ?? "Inbox request failed") : "Inbox request failed",
      );
    }
    return body;
  }
  return {
    async list(limit: number, offset: number): Promise<MemberInboxPage> {
      const body = await send(`/notifications/inbox?limit=${limit}&offset=${offset}`);
      const parsed = inboxPageSchema.safeParse(body);
      if (!parsed.success) throw new ApiClientError(502, "INVALID_RESPONSE", "Invalid inbox response");
      return parsed.data;
    },
    async markRead(notificationIds: string[]) {
      const body = await send("/notifications/inbox/read", notificationIds);
      if (!z.object({ success: z.literal(true) }).safeParse(body).success)
        throw new ApiClientError(502, "INVALID_RESPONSE", "Invalid inbox acknowledgement");
    },
  };
}
