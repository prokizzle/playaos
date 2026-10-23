import type { Page, Response } from "@playwright/test";

const DEFAULT_NAVIGATION_TIMEOUT_MS = 20_000;
const DEFAULT_NAVIGATION_RETRIES = 3;

interface RetryNavigationOptions {
  retries?: number;
  timeout?: number;
  waitUntil?: "commit" | "domcontentloaded" | "load" | "networkidle";
}

export const gotoWithRetries = async (
  page: Page,
  path: string,
  options: RetryNavigationOptions = {},
): Promise<Response | null> => {
  const requestedRetries = options.retries ?? DEFAULT_NAVIGATION_RETRIES;
  const retries = Number.isFinite(requestedRetries)
    ? Math.max(1, Math.floor(requestedRetries))
    : DEFAULT_NAVIGATION_RETRIES;
  const timeout = options.timeout ?? DEFAULT_NAVIGATION_TIMEOUT_MS;
  const waitUntil = options.waitUntil ?? "domcontentloaded";
  let lastError: unknown;

  for (let attempt = 1; attempt <= retries; attempt += 1) {
    try {
      return await page.goto(path, { timeout, waitUntil });
    } catch (error) {
      lastError = error;

      if (attempt < retries) {
        await page.waitForTimeout(1000 * attempt);
      }
    }
  }

  const reason = lastError instanceof Error ? `: ${lastError.message}` : "";
  throw new Error(`Failed to navigate to ${path} after ${retries} attempt(s)${reason}`);
};
