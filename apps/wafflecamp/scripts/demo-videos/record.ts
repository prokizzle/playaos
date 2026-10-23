import { chromium, type Locator, type Page } from "@playwright/test";

import { parseFlowIds } from "./cli";
import { getFlowById } from "./flows";
import { fileForFlow, RECORDINGS_DIR } from "./paths";
import { DEMO_DEFAULT_WAIT_MS, type DemoFlow } from "./types";
import fs from "node:fs/promises";
import path from "node:path";

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || "http://localhost:3000";
const REQUIRE_REAL_DOMAIN_FOR_GOOGLE = process.env.ALLOW_LOCALHOST_DEMOS !== "1";
const GOOGLE_DEMO_DOMAIN = process.env.GOOGLE_DEMO_DOMAIN || "wafflecamp.com";
const DEMO_STORAGE_STATE = process.env.DEMO_STORAGE_STATE;

const clickIfVisible = async (selector: Locator): Promise<boolean> => {
  if (!(await selector.isVisible().catch(() => false))) {
    return false;
  }
  await selector.click({ force: true });
  return true;
};

const openSidebarIfPresent = async (page: Page): Promise<void> => {
  const toggle = page.getByLabel("open sidebar").first();
  if (await toggle.isVisible().catch(() => false)) {
    await toggle.click({ force: true });
    await page.waitForTimeout(500);
  }
};

const runFlowInteractions = async (page: Page, flowId: string): Promise<void> => {
  const pathname = new URL(page.url()).pathname;

  if (flowId === "google-oauth-integrations") {
    if (pathname === "/admin/settings/integrations") {
      await openSidebarIfPresent(page);
      await page.waitForTimeout(800);
      await clickIfVisible(page.getByRole("button", { name: /connect/i }).first());
      await page.waitForTimeout(1200);
    }
    return;
  }

  if (flowId === "pay-dues-wizard") {
    if (pathname === "/member/pay-dues") {
      await page.waitForTimeout(800);
      await clickIfVisible(page.getByRole("button", { name: /continue|next|review/i }).first());
      await page.waitForTimeout(1200);
    }
    return;
  }

  if (flowId === "application-flow") {
    if (pathname === "/apply") {
      await page.waitForTimeout(600);
      await clickIfVisible(page.getByRole("button", { name: /start|continue|next/i }).first());
      await page.waitForTimeout(900);
      await clickIfVisible(page.getByRole("button", { name: /continue|next/i }).first());
      await page.waitForTimeout(1000);
    }
    return;
  }

  if (flowId === "admin-dashboard") {
    if (pathname === "/admin/dashboard" || pathname === "/admin/payments" || pathname === "/admin/members") {
      await openSidebarIfPresent(page);
      await page.waitForTimeout(1000);
    }
  }
};

const ensureNoDevErrorOverlay = async (page: Page): Promise<void> => {
  const errorLocators: Locator[] = [
    page.getByText(/Turbopack/i),
    page.getByText(/Runtime Error/i),
    page.getByText(/Build Error/i),
    page.getByText(/Unhandled Runtime Error/i),
  ];

  for (const locator of errorLocators) {
    if (
      await locator
        .first()
        .isVisible()
        .catch(() => false)
    ) {
      throw new Error("Detected development error overlay. Resolve app errors before recording demo videos.");
    }
  }
};

const ensureNotOnLoginPage = async (page: Page, flow: DemoFlow): Promise<void> => {
  if (!flow.requiresAuth) {
    return;
  }

  const currentUrl = page.url().toLowerCase();
  const onAuthRoute = currentUrl.includes("/auth") || currentUrl.includes("/login") || currentUrl.includes("/sign-in");
  const loginFormVisible = await page
    .locator("input[type='email'], input[type='password']")
    .first()
    .isVisible()
    .catch(() => false);

  if (onAuthRoute || loginFormVisible) {
    throw new Error(
      `Recording halted for "${flow.id}" because browser is unauthenticated. Provide a valid storage state for ${BASE_URL} via DEMO_STORAGE_STATE.`,
    );
  }
};

const recordFlow = async (flow: DemoFlow): Promise<void> => {
  const baseHost = (() => {
    try {
      return new URL(BASE_URL).hostname;
    } catch {
      return "";
    }
  })();

  if (REQUIRE_REAL_DOMAIN_FOR_GOOGLE && flow.id === "google-oauth-integrations" && BASE_URL.includes("localhost")) {
    throw new Error(
      `Google OAuth demo must be recorded on ${GOOGLE_DEMO_DOMAIN}. Set PLAYWRIGHT_BASE_URL accordingly.`,
    );
  }

  if (
    REQUIRE_REAL_DOMAIN_FOR_GOOGLE &&
    flow.id === "google-oauth-integrations" &&
    baseHost !== GOOGLE_DEMO_DOMAIN &&
    !baseHost.endsWith(`.${GOOGLE_DEMO_DOMAIN}`)
  ) {
    throw new Error(
      `Google OAuth demo requires a ${GOOGLE_DEMO_DOMAIN} host. Current host: ${baseHost || "invalid URL"}.`,
    );
  }

  const browser = await chromium.launch({ headless: true });
  let context: Awaited<ReturnType<typeof browser.newContext>> | null = null;

  try {
    const storageStatePath = DEMO_STORAGE_STATE || flow.storageState;
    context = await browser.newContext({
      baseURL: BASE_URL,
      viewport: { width: 1440, height: 900 },
      recordVideo: { dir: RECORDINGS_DIR, size: { width: 1440, height: 900 } },
      storageState: storageStatePath && (await fileExists(storageStatePath)) ? storageStatePath : undefined,
    });

    const page = await context.newPage();
    for (const step of flow.steps) {
      await page.goto(step.route, { waitUntil: "networkidle" });
      await ensureNotOnLoginPage(page, flow);
      await ensureNoDevErrorOverlay(page);
      await runFlowInteractions(page, flow.id);
      await ensureNotOnLoginPage(page, flow);
      await ensureNoDevErrorOverlay(page);
      await page.waitForTimeout(step.waitMs ?? DEMO_DEFAULT_WAIT_MS);
    }

    const video = page.video();
    if (!video) {
      throw new Error(`No video recorded for flow: ${flow.id}`);
    }

    await context.close();
    context = null;

    const tempVideoPath = await video.path();
    const destinationPath = fileForFlow(RECORDINGS_DIR, flow.id, "webm");
    await fs.copyFile(tempVideoPath, destinationPath);
    console.log(`recorded flow: ${flow.id} -> ${destinationPath}`);
  } finally {
    if (context) {
      await context.close().catch(() => undefined);
    }
    await browser.close().catch(() => undefined);
  }
};

const fileExists = async (candidatePath: string): Promise<boolean> => {
  try {
    await fs.access(path.resolve(candidatePath));
    return true;
  } catch {
    return false;
  }
};

const main = async (): Promise<void> => {
  await fs.mkdir(RECORDINGS_DIR, { recursive: true });
  const flowIds = parseFlowIds(process.argv);
  for (const flowId of flowIds) {
    const flow = getFlowById(flowId);
    await recordFlow(flow);
  }
};

main().catch((error: unknown) => {
  console.error("recording failed", error);
  process.exitCode = 1;
});
