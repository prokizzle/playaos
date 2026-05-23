import { logError } from "@playa-os/portal-infra/errors/logger";
import PQueue from "p-queue";
import { Resend } from "resend";

// Lazy singleton — avoids build-time initialization errors when RESEND_API_KEY
// is unavailable (e.g., during `next build` in CI).
let resendInstance: Resend | null = null;

export function getResend(): Resend {
  if (!resendInstance) {
    if (!process.env.RESEND_API_KEY) {
      throw new Error("RESEND_API_KEY environment variable is not set");
    }
    resendInstance = new Resend(process.env.RESEND_API_KEY);
  }
  return resendInstance;
}

/**
 * Rate-limited queue for all Resend API calls.
 * Resend enforces 2 requests/second per team. We cap at 1 request per 500ms
 * (= 2/s) with concurrency 1 to guarantee serialization.
 */
export const resendQueue = new PQueue({
  concurrency: 1,
  interval: 500,
  intervalCap: 1,
});

/**
 * Enqueue a Resend API call and await its result.
 * Use for operations where the caller needs the response.
 */
export async function enqueueResend<T>(fn: () => PromiseLike<T> | Promise<T>): Promise<T> {
  const result = await resendQueue.add(() => fn());
  if (result === undefined) {
    throw new Error("Resend queue task was aborted or timed out");
  }
  return result;
}

/**
 * Enqueue a Resend API call without awaiting — errors are logged, not thrown.
 * Use for fire-and-forget cleanup (e.g., contact removal on user delete).
 */
export function enqueueResendFireAndForget(fn: () => Promise<unknown>): void {
  resendQueue.add(fn).catch((err) => {
    logError(err, { action: "enqueueResendFireAndForget" });
  });
}
