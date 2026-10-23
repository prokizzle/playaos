"use server";
import { withErrorHandling } from "@/lib/errors/handler";
import { requirePlayaosAdmin } from "@/lib/playaos/request";

export async function retryEmail(emailLogId: string) {
  return withErrorHandling(async () => (await requirePlayaosAdmin()).communications.retryEmail(emailLogId), {
    action: "retryEmail",
  });
}
export async function retryAllFailed() {
  return withErrorHandling(async () => (await requirePlayaosAdmin()).communications.retryAllFailed(), {
    action: "retryAllFailed",
  });
}
export async function dismissQueuedEmail(emailLogId: string) {
  return withErrorHandling(async () => (await requirePlayaosAdmin()).communications.dismissQueuedEmail(emailLogId), {
    action: "dismissQueuedEmail",
  });
}
