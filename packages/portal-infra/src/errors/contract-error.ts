/**
 * Recognition for `@playa-os/portal-data`'s `ContractError` without importing it
 * into `portal-infra` — `portal-data` depends on this package, so a real import
 * would be a cycle. The check is duck-typed on the fields the class sets.
 */

/** The human-readable message of a `ContractError` precondition, or `null`. */
export function contractPreconditionMessage(error: unknown): string | null {
  if (typeof error !== "object" || error === null) return null;
  const candidate = error as { name?: unknown; type?: unknown; message?: unknown };
  if (
    candidate.name !== "ContractError" ||
    candidate.type !== "precondition" ||
    typeof candidate.message !== "string"
  ) {
    return null;
  }
  return candidate.message.replace(/^Contract violation \(precondition\): /, "");
}
