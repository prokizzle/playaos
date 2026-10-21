import "server-only";

import { receiveConfiguredApplicationReply } from "../../applications/receive-reply";
import { getReceivingAdapter } from "./adapters";
import { loadReceivingContext } from "./config";
import { ReceivingError } from "./types";

/** Provider-specific authentication stays in adapters; the conversation service sees one contract. */
export async function handleReceivingRequest(request: Request, provider: string): Promise<Response> {
  try {
    const adapter = getReceivingAdapter(provider);
    const context = await loadReceivingContext(new URL(request.url).hostname, provider);
    const reader = request.body?.getReader();
    if (!reader) throw new ReceivingError("Missing request body", 400);
    const chunks: Uint8Array[] = [];
    let length = 0;
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      length += chunk.value.length;
      if (length > 262_144) {
        await reader.cancel();
        throw new ReceivingError("Request is too large", 413);
      }
      chunks.push(chunk.value);
    }
    const raw = Buffer.concat(chunks).toString("utf8");
    const email = await adapter.receive(raw, request.headers, context.credentials);
    if (!email) return Response.json({ received: true });
    return receiveConfiguredApplicationReply(email, {
      orgId: context.orgId,
      hostname: context.hostname,
      inboundDomain: context.config.inboundDomain,
      forwardingIntegrationId: context.config.forwardingIntegrationId,
    });
  } catch (error) {
    const status = error instanceof ReceivingError ? error.status : 503;
    return Response.json(
      { error: error instanceof ReceivingError ? error.message : "Receiving temporarily unavailable" },
      { status, headers: { "Cache-Control": "no-store" } },
    );
  }
}
