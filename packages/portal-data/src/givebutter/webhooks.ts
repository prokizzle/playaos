import { GivebutterApiError, GivebutterClient } from "./client";

/** Event subscriptions PlayaOS provisions for each org's Givebutter webhook. */
export const GIVEBUTTER_WEBHOOK_EVENTS = ["transaction.succeeded", "ticket.created", "refund.created"];

export interface ProvisionedWebhook {
  webhookId: string;
  signingSecret: string;
}

/**
 * Idempotently ensure a Givebutter webhook exists for `webhookUrl` and return its
 * id + signing secret (PLA-766).
 *
 * Resolution order: reuse the stored webhook id if it still exists, else match an
 * existing webhook by url (covers first connect and a lost id); update the matched
 * webhook's events or create a fresh one. Givebutter exposes the signing secret as
 * the nullable `signature` field, so we re-read the webhook when it is omitted.
 */
export async function provisionGivebutterWebhook(params: {
  apiKey: string;
  webhookUrl: string;
  events?: string[];
  existingWebhookId?: string | null;
}): Promise<ProvisionedWebhook> {
  const { apiKey, webhookUrl, existingWebhookId } = params;
  const events = params.events ?? GIVEBUTTER_WEBHOOK_EVENTS;
  const client = new GivebutterClient(apiKey);

  // 1. Reuse the stored webhook id if it still exists on Givebutter's side.
  let webhook = existingWebhookId
    ? await client.getWebhook(existingWebhookId).catch((error) => {
        if (error instanceof GivebutterApiError && error.statusCode === 404) return null;
        throw error;
      })
    : null;

  // 2. Otherwise match an existing webhook by url (first connect, or the id was lost).
  if (!webhook) {
    webhook = (await client.listWebhooks()).data.find((w) => w.url === webhookUrl) ?? null;
  }

  // 3. Sync the matched webhook's events, or create a new one.
  webhook = webhook
    ? await client.updateWebhook(webhook.id, { url: webhookUrl, events })
    : await client.createWebhook({ url: webhookUrl, events });

  // The signing secret may be omitted on create/update — re-read to obtain it.
  let signingSecret = webhook.signature;
  if (!signingSecret) {
    signingSecret = (await client.getWebhook(webhook.id)).signature;
  }
  if (!signingSecret) {
    throw new Error(`Givebutter did not return a signing secret for webhook ${webhook.id}`);
  }

  return { webhookId: webhook.id, signingSecret };
}
