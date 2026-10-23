import { test as setup } from "@playwright/test";

import { gotoWithRetries } from "./fixtures/navigation";

const PUBLIC_SETUP_TIMEOUT_MS = 150_000;
const PUBLIC_NAVIGATION_TIMEOUT_MS = 15_000;
const PUBLIC_NAVIGATION_RETRIES = 2;
const PUBLIC_WARMUP_ROUTES = ["/", "/apply", "/privacy", "/unsubscribed?error=missing_token"];

setup.setTimeout(PUBLIC_SETUP_TIMEOUT_MS);

setup("warm public routes", async ({ page }) => {
  for (const route of PUBLIC_WARMUP_ROUTES) {
    await gotoWithRetries(page, route, {
      retries: PUBLIC_NAVIGATION_RETRIES,
      timeout: PUBLIC_NAVIGATION_TIMEOUT_MS,
    });
  }
});
