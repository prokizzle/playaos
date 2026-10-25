import { PostHog } from "posthog-node";
import * as Sentry from "@sentry/nextjs";

// Vercel functions are short-lived, so we explicitly shutdown() after
// each capture rather than caching a long-lived client. flushAt:1 means
// the event ships in the same request lifecycle — no risk of losing it
// when the lambda freezes.
function createServerClient(): PostHog | null {
  const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;
  if (!token) return null;
  return new PostHog(token, {
    host: process.env.NEXT_PUBLIC_POSTHOG_HOST ?? "https://us.i.posthog.com",
    flushAt: 1,
    flushInterval: 0,
  });
}

export async function capturePostHogServer(args: {
  distinctId: string;
  event: string;
  properties?: Record<string, unknown>;
}): Promise<void> {
  const client = createServerClient();
  if (!client) return;
  try {
    client.capture({
      distinctId: args.distinctId,
      event: args.event,
      properties: args.properties,
    });
    await client.shutdown();
  } catch {
    Sentry.captureMessage("PostHog server capture failed", {
      level: "warning",
      tags: { kind: "posthog", op: "server-capture" },
    });
  }
}
