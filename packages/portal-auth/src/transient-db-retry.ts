const TRANSIENT_DB_MESSAGE_FRAGMENTS = [
  "db_connection_closed",
  "failed to connect to database",
  "connection terminated unexpectedly",
  "connection closed",
  "terminating connection",
];

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "object" && error !== null) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string") return message;
  }
  return "";
}

export function isTransientDbConnectionError(error: unknown): boolean {
  const message = errorMessage(error).toLowerCase();
  return TRANSIENT_DB_MESSAGE_FRAGMENTS.some((fragment) => message.includes(fragment));
}

export async function withTransientDbRetry<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (!isTransientDbConnectionError(error)) throw error;
    return await run();
  }
}
