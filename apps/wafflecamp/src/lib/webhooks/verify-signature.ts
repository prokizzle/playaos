import { createHash, randomUUID, timingSafeEqual } from "node:crypto";

interface WebhookSignatureFailureContextInput {
  readonly request: Request;
  readonly provider: string;
  readonly signatureHeaderName: string;
  readonly signature: string | null;
  readonly payload: string;
}

export function buildWebhookSignatureFailureContext({
  request,
  provider,
  signatureHeaderName,
  signature,
  payload,
}: WebhookSignatureFailureContextInput): Record<string, unknown> {
  const url = new URL(request.url);
  const vercelId = getNonEmptyHeader(request.headers, "x-vercel-id");
  const requestId = getNonEmptyHeader(request.headers, "x-request-id");
  const cfRay = getNonEmptyHeader(request.headers, "cf-ray");
  const correlationId = vercelId ?? requestId ?? cfRay ?? randomUUID();

  return {
    provider,
    route: url.pathname,
    method: request.method,
    correlationId,
    signatureHeaderName,
    signaturePresent: Boolean(signature),
    signatureLength: signature?.length ?? 0,
    payloadLength: payload.length,
    payloadSha256: createHash("sha256").update(payload).digest("hex").slice(0, 16),
    contentType: request.headers.get("content-type"),
    userAgent: request.headers.get("user-agent"),
    vercelId,
    requestId,
    cfRay,
  };
}

function getNonEmptyHeader(headers: Headers, name: string): string | null {
  const value = headers.get(name)?.trim();
  return value ? value : null;
}

export function isWebhookSignatureError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return error.name === "SignatureError" || error.message.toLowerCase().includes("signature verification failed");
}

export function verifyGivebutterSignature(_payload: string, signature: string, secret: string): boolean {
  // Givebutter sends the secret directly in the signature header
  try {
    return timingSafeEqual(Buffer.from(signature), Buffer.from(secret));
  } catch {
    return false;
  }
}
