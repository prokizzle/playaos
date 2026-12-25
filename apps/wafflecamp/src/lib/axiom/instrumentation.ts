/**
 * Local copy of `@playa-os/portal-infra/axiom/instrumentation` (ADR-137). Camp websites consume only public
 * `@playaos/*` contracts, never internal `@playa-os/*` packages, so the Axiom wiring is duplicated here.
 * Keep the two copies in step.
 */
/**
 * `onRequestError` for an app's `instrumentation.ts`, reporting uncaught request errors to Axiom.
 *
 * Deliberately not `@axiomhq/nextjs`'s `createOnRequestError`: that one attaches the whole request,
 * headers included, so Supabase session cookies and bearer tokens would ship to Axiom. This keeps the
 * method, the path without its query string (OAuth callbacks carry codes there) and Next's route
 * context. Never throws, and never delays the response.
 */
import type { Logger } from "@axiomhq/logging";

import { axiomLogger, scheduleAxiomFlush } from "./logger";
import { redactSecrets, redactString } from "./redact";

/** Mirrors the parameters of Next's `Instrumentation.onRequestError`, kept local so this file needs no `next` import. */
export interface RequestErrorRequest {
  path: string;
  method: string;
  headers?: unknown;
}

export interface RequestErrorContext {
  routerKind: string;
  routePath: string;
  routeType: string;
  renderSource?: string;
  revalidateReason?: string;
}

function stripQuery(path: unknown): string {
  if (typeof path !== "string") return "";
  const index = path.search(/[?#]/);
  return index === -1 ? path : path.slice(0, index);
}

function describeRequestError(error: unknown, request: RequestErrorRequest, context: RequestErrorContext) {
  const path = stripQuery(request.path);
  const route = {
    method: request.method,
    path,
    routerKind: context.routerKind,
    routePath: context.routePath,
    routeType: context.routeType,
    ...(context.renderSource && { renderSource: context.renderSource }),
    ...(context.revalidateReason && { revalidateReason: context.revalidateReason }),
  };

  if (error instanceof Error) {
    const digest = (error as { digest?: unknown }).digest;
    return {
      message: error.message,
      fields: {
        ...route,
        name: error.name,
        stack: error.stack,
        ...(typeof digest === "string" && { digest }),
      },
    };
  }
  return { message: `${request.method} ${path} ${context.routeType}`, fields: { ...route, error: String(error) } };
}

export function createAxiomOnRequestError(logger: Logger = axiomLogger) {
  return async (error: unknown, request: RequestErrorRequest, context: RequestErrorContext): Promise<void> => {
    try {
      const { message, fields } = describeRequestError(error, request, context);
      logger.error(redactString(message), redactSecrets(fields));
      if (logger === axiomLogger) {
        scheduleAxiomFlush();
      } else {
        await logger.flush();
      }
    } catch {
      // Intentionally empty: error reporting must never raise a second error.
    }
  };
}

/** Ready-made handler on the shared logger. Inert when Axiom is not configured. */
export const axiomOnRequestError = createAxiomOnRequestError();
