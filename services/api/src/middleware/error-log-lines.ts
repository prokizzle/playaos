import { ApiError } from "../lib/errors";

interface ErrorLogInput {
  requestId: string | undefined;
  method: string;
  path: string;
  status: number;
  errorCode: string;
  errorClass: string;
}

interface RateLimitLogInput {
  requestId: string | undefined;
  method: string;
  path: string;
  orgId?: string;
  keyId?: string;
  retryAfterSeconds: number;
}

export function isProductionRuntime(env: NodeJS.ProcessEnv): boolean {
  return env.VERCEL_ENV === "production" || (!env.VERCEL_ENV && env.NODE_ENV === "production");
}

export function getStatusCode(err: Error): number {
  return err instanceof ApiError ? err.statusCode : 500;
}

export function getErrorCode(err: Error): string {
  return err instanceof ApiError ? err.code : "UNKNOWN";
}

export function buildProductionErrorLog(input: ErrorLogInput) {
  return {
    requestId: input.requestId,
    method: input.method,
    path: input.path,
    status: input.status,
    errorCode: input.errorCode,
    errorClass: input.errorClass,
  };
}

export function buildRateLimitHitLog(input: RateLimitLogInput) {
  return {
    level: "warn",
    event: "rate_limit_hit",
    timestamp: new Date().toISOString(),
    method: input.method,
    path: input.path,
    requestId: input.requestId,
    orgId: input.orgId,
    keyId: input.keyId,
    retryAfterSeconds: input.retryAfterSeconds,
  };
}
