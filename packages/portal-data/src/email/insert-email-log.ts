import { dbAdmin } from "@playa-os/db/client";
import { emailLogs } from "@playa-os/db/schema";
import { isUniqueViolation } from "@playa-os/portal-infra/db/errors";
import { logWarning } from "@playa-os/portal-infra/errors/logger";

const DEFAULT_ATTEMPTS = 3;

export function isTransientEmailLogTransportError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const code = (error as NodeJS.ErrnoException).code;
  if (code === "ECONNRESET" || code === "ETIMEDOUT" || code === "ECONNREFUSED") return true;
  return /ECONNRESET|ETIMEDOUT|ECONNREFUSED|TLS|socket hang up|Connection reset/i.test(error.message);
}

export async function insertEmailLogWithRetry(
  values: typeof emailLogs.$inferInsert,
  attempts = DEFAULT_ATTEMPTS,
): Promise<void> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      await dbAdmin.insert(emailLogs).values(values);
      return;
    } catch (error) {
      lastError = error;
      // First insert likely committed before the socket reset — treat as success.
      if (isUniqueViolation(error)) return;
      if (!isTransientEmailLogTransportError(error)) throw error;
      if (attempt === attempts) break;
    }
  }
  logWarning("email_logs write exhausted retries", {
    action: "insertEmailLogWithRetry",
    extra: {
      attempts,
      error: lastError instanceof Error ? lastError.message : String(lastError),
    },
  });
}
