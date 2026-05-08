// Postgres SQLSTATE 23505 = unique violation. Drizzle re-throws the underlying
// pg error; modern drivers attach `.code` but older paths only set the message,
// so check both. Used to detect that a unique-index INSERT raced — the row
// already exists.
const PG_UNIQUE_VIOLATION = "23505";

export function isUniqueViolation(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  const code = (err as { code?: unknown }).code;
  if (typeof code === "string" && code === PG_UNIQUE_VIOLATION) return true;
  return (
    err instanceof Error && (/duplicate key value/i.test(err.message) || err.message.includes(PG_UNIQUE_VIOLATION))
  );
}
