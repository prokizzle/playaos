import { TRPCError } from "@trpc/server";

/** A failed result from a shared portal-data core operation (`{ ok: false, code, error }`). */
export interface CoreFailure {
  ok: false;
  code: string;
  error: string;
}

/**
 * Map a shared portal-data core error code to its tRPC error code (PLA-910).
 *
 * One canonical mapping so every router responds consistently and a new code is
 * added in exactly one place instead of drifting across inline ternaries. The
 * transition and member cores emit disjoint code sets, so this superset is
 * behavior-equivalent to the per-router mappings it replaces:
 *   - `not_found`            → NOT_FOUND
 *   - `capacity` / `conflict`→ CONFLICT
 *   - `plan_limit`           → PRECONDITION_FAILED
 *   - `internal`             → INTERNAL_SERVER_ERROR
 *   - anything else (e.g. `validation`) → BAD_REQUEST
 */
export function mapCoreErrorCode(code: string): TRPCError["code"] {
  switch (code) {
    case "not_found":
      return "NOT_FOUND";
    case "capacity":
    case "conflict":
      return "CONFLICT";
    case "plan_limit":
      return "PRECONDITION_FAILED";
    case "internal":
      return "INTERNAL_SERVER_ERROR";
    default:
      return "BAD_REQUEST";
  }
}

/** Throw a `TRPCError` for a failed core result, mapping its code (PLA-910). */
export function throwCoreFailure(result: CoreFailure): never {
  throw new TRPCError({ code: mapCoreErrorCode(result.code), message: result.error });
}
