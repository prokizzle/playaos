import { type NextRequest, NextResponse } from "next/server";

import { parseBody } from "next-sanity/webhook";

import { invalidate, MARKETING_PATHS } from "@/lib/cache";
import { logError, logInfo, logWarning } from "@/lib/errors/logger";
import { buildWebhookSignatureFailureContext, isWebhookSignatureError } from "@/lib/webhooks/verify-signature";

/**
 * Sanity GROQ webhook → ISR revalidation for marketing routes.
 *
 * Configure in Sanity Manage → API → Webhooks:
 * - URL: https://<your-domain>/api/sanity/revalidate
 * - Dataset: production (or match NEXT_PUBLIC_SANITY_DATASET)
 * - Secret: set SANITY_WEBHOOK_SECRET in Vercel to the same value
 */
export async function POST(req: NextRequest): Promise<Response> {
  const secret = process.env.SANITY_WEBHOOK_SECRET;
  if (!secret?.trim()) {
    return NextResponse.json({ message: "SANITY_WEBHOOK_SECRET is not configured" }, { status: 501 });
  }

  const diagnosticsRequest = req.clone();

  try {
    const { isValidSignature } = await parseBody(req, secret, false);

    if (isValidSignature !== true) {
      const rawPayload = await diagnosticsRequest.text();
      logWarning("Sanity webhook signature verification failed", {
        action: "POST /api/sanity/revalidate",
        extra: buildWebhookSignatureFailureContext({
          request: req,
          provider: "sanity",
          signatureHeaderName: "sanity-webhook-signature",
          signature: req.headers.get("sanity-webhook-signature"),
          payload: rawPayload,
        }),
      });
      return NextResponse.json({ message: "Invalid signature" }, { status: 401 });
    }

    invalidate.marketingPaths();

    logInfo("Sanity webhook revalidated marketing paths", {
      action: "POST /api/sanity/revalidate",
      extra: { paths: [...MARKETING_PATHS] },
    });

    return NextResponse.json({ revalidated: true, paths: MARKETING_PATHS });
  } catch (err) {
    if (isWebhookSignatureError(err)) {
      const rawPayload = await diagnosticsRequest.text().catch(() => "");
      logWarning("Sanity webhook signature verification failed", {
        action: "POST /api/sanity/revalidate",
        extra: buildWebhookSignatureFailureContext({
          request: req,
          provider: "sanity",
          signatureHeaderName: "sanity-webhook-signature",
          signature: req.headers.get("sanity-webhook-signature"),
          payload: rawPayload,
        }),
      });
      return NextResponse.json({ message: "Invalid signature" }, { status: 401 });
    }

    logError(err, { action: "POST /api/sanity/revalidate" });
    return NextResponse.json({ message: "Revalidation failed" }, { status: 500 });
  }
}
