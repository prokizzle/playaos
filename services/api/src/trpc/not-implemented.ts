import { TRPCError } from "@trpc/server";

/**
 * Frozen tRPC surface (ADR-054). Missing integrations must fail loudly so
 * callers don't treat empty placeholders as real data. Prefer REST `/api/v1`
 * or workers for new work — do not implement these on tRPC.
 */
export function notImplementedOnFrozenTrpc(capability: string): never {
  throw new TRPCError({
    code: "NOT_IMPLEMENTED",
    message: `${capability} is not available on frozen tRPC (ADR-054). Use REST /api/v1 or workers.`,
  });
}

/**
 * Marks a frozen tRPC gap that is intentionally skipped rather than thrown on
 * (ADR-054) — post-mutation side effects, unimplemented query enrichments, etc.
 * Capability string is for grep / call-site intent; the body is a no-op.
 */
export function skippedSideEffectOnFrozenTrpc(_capability: string): void {
  // no-op by design
}
