import * as Sentry from "@sentry/nextjs";

import { axiomOnRequestError } from "@/lib/axiom/instrumentation";

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("../sentry.server.config");
  }

  if (process.env.NEXT_RUNTIME === "edge") {
    await import("../sentry.edge.config");
  }
}

export const onRequestError: typeof Sentry.captureRequestError = (...args) => {
  // Axiom first, fire-and-forget: it never throws or rejects, and is inert without AXIOM_TOKEN (ADR-137).
  // The try/catch keeps Sentry reporting intact even if that contract ever breaks.
  try {
    void axiomOnRequestError(...args);
  } catch {
    // Intentionally empty: Sentry below is the report of record.
  }
  return Sentry.captureRequestError(...args);
};
