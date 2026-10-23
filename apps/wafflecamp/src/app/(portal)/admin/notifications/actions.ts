"use server";
import { withErrorHandling } from "@/lib/errors/handler";
import { requirePlayaosAdmin } from "@/lib/playaos/request";

import type { PushAudience } from "./constants";

export type { NotificationLogEntry } from "@/lib/playaos/domains/notifications-legacy";

export async function sendPushNotification(input: { audience: PushAudience; title: string; body: string }) {
  return withErrorHandling(async () => (await requirePlayaosAdmin()).communications.sendPushNotification(input), {
    action: "sendPushNotification",
  });
}
export async function getNotificationHistory() {
  return (await requirePlayaosAdmin()).communications.getNotificationHistory();
}
