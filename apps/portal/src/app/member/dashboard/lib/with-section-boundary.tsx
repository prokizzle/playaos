import type { ReactNode } from "react";

import { logError } from "@playa-os/portal-infra/errors/logger";

/**
 * Wrap a server-rendered dashboard section in a consistent error boundary:
 * - Re-throw AuthError so the parent auth gate can redirect / 401 cleanly.
 * - Catch + log everything else, render a small inline error tile instead of
 *   bubbling and killing the whole dashboard.
 *
 * Each section gets its own boundary so one slow/failing query doesn't tear
 * down the rest of the page.
 */
export async function withSectionBoundary<T extends ReactNode>(
  action: string,
  fn: () => Promise<T>,
): Promise<T | ReactNode> {
  try {
    return await fn();
  } catch (error) {
    // Let auth + Next.js control-flow errors propagate. Next.js drives
    // redirect()/notFound() by throwing errors whose `digest` starts with
    // `NEXT_` — swallowing them silently breaks navigation.
    if (error instanceof Error) {
      if (error.constructor.name === "AuthError") throw error;
      const digest = (error as { digest?: unknown }).digest;
      if (typeof digest === "string" && digest.startsWith("NEXT_")) throw error;
    }
    logError(error, { action });
    return <SectionError />;
  }
}

function SectionError() {
  return (
    <div role="alert" className="rounded-lg border border-error/20 bg-error/5 p-4 text-error text-sm">
      Unable to load dashboard data. Please refresh the page.
    </div>
  );
}
