import "server-only";

import { z } from "zod";

import { formatFromAddress } from "../providers/from-address";
import { ResendProvider } from "../providers/resend";
import { SesProvider } from "../providers/ses";
import type { EmailProvider } from "../providers/types";
import { type EmailIntegrationDatabase, loadEmailIntegration } from "./config";
import { EmailConfigurationError } from "./types";
import { createHash } from "node:crypto";

/** Explicit selection only: no global credential or provider fallback on this path. */
export async function getConfiguredReplySender(
  orgId: string,
  integrationId: string,
  database?: EmailIntegrationDatabase,
): Promise<{ provider: EmailProvider; from: string; fingerprint: string }> {
  const integration = await loadEmailIntegration(orgId, integrationId, database);
  const parsed = z
    .object({
      fromAddress: z.string().email(),
      fromName: z
        .string()
        .trim()
        .regex(/^[^\r\n]*$/)
        .optional(),
    })
    .safeParse(integration.credentials);
  if (!parsed.success) throw new EmailConfigurationError("Forwarding sender is not configured");
  const from = formatFromAddress(parsed.data.fromName ?? "", parsed.data.fromAddress);
  // Pin the complete privileged account/sender configuration without storing a second secret.
  const fingerprint = createHash("sha256")
    .update(JSON.stringify([integration.provider, integration.credentials]))
    .digest("hex");
  if (integration.provider === "resend") {
    const apiKey = z.string().trim().min(1).safeParse(integration.credentials.apiKey);
    if (!apiKey.success) throw new EmailConfigurationError("Forwarding credentials are unavailable");
    return { provider: new ResendProvider(apiKey.data, parsed.data), from, fingerprint };
  }
  try {
    return {
      provider: new SesProvider(integration.credentials, { configuredIntegration: true, maxAttempts: 1 }),
      from,
      fingerprint,
    };
  } catch {
    throw new EmailConfigurationError("Forwarding sender configuration is invalid");
  }
}
