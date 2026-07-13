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
  existingWebhookSecret?: string | null;
}): Promise<ProvisionedWebhook> {
  const { apiKey, webhookUrl, existingWebhookId, existingWebhookSecret } = params;
  const events = params.events ?? GIVEBUTTER_WEBHOOK_EVENTS;
  const client = new GivebutterClient(apiKey);
  let matchingWebhooks: Awaited<ReturnType<GivebutterClient["listWebhooks"]>>["data"] = [];

  // 1. Reuse the stored webhook id if it still exists on Givebutter's side.
  let webhook = existingWebhookId
    ? await client.getWebhook(existingWebhookId).catch((error) => {
        if (error instanceof GivebutterApiError && error.statusCode === 404) return null;
        throw error;
      })
    : null;

  // 2. Otherwise match an existing webhook by url (first connect, or the id was lost).
  if (!webhook) {
    matchingWebhooks = (await client.listWebhooks()).data.filter((w) => w.url === webhookUrl);
    webhook = matchingWebhooks.find((w) => w.signature) ?? matchingWebhooks[0] ?? null;
  }

  // Givebutter does not reliably return a secret when reading an existing webhook.
  // If we cannot prove that the matched webhook's secret is already stored locally,
  // disable the orphan and create a fresh webhook so setup can obtain a secret.
  let knownSecret = webhook?.signature ?? (webhook?.id === existingWebhookId ? existingWebhookSecret : null);
  if (matchingWebhooks.length === 0 && knownSecret) {
    matchingWebhooks = (await client.listWebhooks()).data.filter((w) => w.url === webhookUrl);
  }
  if (knownSecret) {
    for (const orphan of matchingWebhooks) {
      if (orphan.id !== webhook?.id && !orphan.signature) {
        await client.updateWebhook(orphan.id, { url: webhookUrl, events, enabled: false });
      }
    }
  } else if (webhook && !knownSecret) {
    if (matchingWebhooks.length === 0) {
      matchingWebhooks = (await client.listWebhooks()).data.filter((w) => w.url === webhookUrl);
    }
    for (const orphan of matchingWebhooks) {
      if (!orphan.signature) {
        await client.updateWebhook(orphan.id, { url: webhookUrl, events, enabled: false });
      }
    }
    webhook = null;
  }

  // 3. Sync the matched webhook's events, or create a new one.
  if (webhook) {
    webhook = await client.updateWebhook(webhook.id, { url: webhookUrl, events });
  } else {
    try {
      webhook = await client.createWebhook({ url: webhookUrl, events });
    } catch (error) {
      const responseBody = error instanceof GivebutterApiError ? error.responseBody : null;
      const duplicateMessage =
        responseBody && typeof responseBody === "object" && "message" in responseBody
          ? responseBody.message
          : undefined;
      if (
        error instanceof GivebutterApiError &&
        error.statusCode === 422 &&
        duplicateMessage === "A webhook with these values already exists."
      ) {
        matchingWebhooks = (await client.listWebhooks()).data.filter((w) => w.url === webhookUrl);
        webhook = matchingWebhooks.find((w) => w.signature) ?? matchingWebhooks[0] ?? null;
        knownSecret = webhook?.signature ?? null;
        if (!webhook) throw error;
        if (knownSecret) {
          for (const orphan of matchingWebhooks) {
            if (orphan.id !== webhook.id && !orphan.signature) {
              await client.updateWebhook(orphan.id, { url: webhookUrl, events, enabled: false });
            }
          }
          webhook = await client.updateWebhook(webhook.id, { url: webhookUrl, events });
        } else {
          for (const orphan of matchingWebhooks) {
            await client.updateWebhook(orphan.id, { url: webhookUrl, events, enabled: false });
          }
          webhook = await client.createWebhook({ url: webhookUrl, events });
        }
      } else {
        throw error;
      }
    }
  }

  // The signing secret may be omitted on create/update — re-read to obtain it.
  let signingSecret = webhook.signature ?? knownSecret;
  if (!signingSecret) {
    signingSecret = (await client.getWebhook(webhook.id)).signature;
  }
  if (!signingSecret) {
    throw new Error(`Givebutter did not return a signing secret for webhook ${webhook.id}`);
  }

  return { webhookId: webhook.id, signingSecret };
}
