/**
 * Explicit allowlist for admin Server Action exports that do not reach a gate
 * token via same-file BFS (PLA-1083 / ADR-077 Phase 5).
 *
 * Key: `relative/path/from/admin::exportName`
 * Value: rationale (required — empty strings are rejected by the guard test)
 *
 * Prefer fixing the action over adding an entry. Cross-file transitive calls are
 * out of scope for v1 of the scanner; same-file wrappers that call gated siblings
 * already pass without allowlisting.
 */
export const ADMIN_ACTION_AUTH_ALLOWLIST: Record<string, string> = {
  // Empty once Phases 1–3 land on this branch tip. Add only with written rationale.
};
