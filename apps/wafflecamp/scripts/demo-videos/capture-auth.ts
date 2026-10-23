import { chromium } from "@playwright/test";

import fs from "node:fs/promises";
import path from "node:path";
import { stdin as input, stdout as output } from "node:process";
import readline from "node:readline/promises";

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || "http://localhost:3000";
const OUTPUT_STATE = process.env.DEMO_STORAGE_STATE || path.resolve("artifacts/demo-videos/auth/wafflecamp-auth.json");

const main = async (): Promise<void> => {
  await fs.mkdir(path.dirname(OUTPUT_STATE), { recursive: true });

  const browser = await chromium.launch({ headless: false });
  const context = await browser.newContext({ baseURL: BASE_URL, viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.goto("/auth/login", { waitUntil: "domcontentloaded" });

  const rl = readline.createInterface({ input, output });
  try {
    await rl.question(
      `Complete login in the opened browser for ${BASE_URL}, then press Enter here to save session to ${OUTPUT_STATE}...`,
    );
    await context.storageState({ path: OUTPUT_STATE });
    console.log(`saved storage state: ${OUTPUT_STATE}`);
  } finally {
    rl.close();
    await browser.close();
  }
};

main().catch((error: unknown) => {
  console.error("auth capture failed", error);
  process.exitCode = 1;
});
