interface LockConflictLogInput {
  requestId: string | undefined;
  method: string;
  path: string;
  orgId?: string;
  keyId?: string;
}

/**
 * A deadlock or serialization abort the API answered 409 CONFLICT (playa-0i3qp.11.2.38). Warn, not
 * Sentry: the transaction rolled back and the client can retry. The count per path is the signal.
 */
export function buildLockConflictLog(input: LockConflictLogInput) {
  return {
    level: "warn",
    event: "lock_conflict",
    timestamp: new Date().toISOString(),
    method: input.method,
    path: input.path,
    requestId: input.requestId,
    orgId: input.orgId,
    keyId: input.keyId,
  };
}
