import { expect, test } from "@playwright/test";

/**
 * Proves the widget CSP is ENFORCEABLE, not merely declared (PLA-1042).
 *
 * `services/api/app/mcp/protocol.test.ts` proves `resourceDomains` survives the JSON-RPC wire
 * (via a synthetic widget — no shipped widget currently declares any). It cannot prove a browser
 * given that policy actually permits the thumbnails and refuses everything else — jsdom does not
 * implement CSP, so no vitest test can.
 *
 * The failure this guards is silent by construction: a CSP that omits the real image host blocks
 * every thumbnail inside the host's sandboxed iframe, and the server sees nothing at all. The
 * only signal is a `securitypolicyviolation` event in the frame.
 *
 * NOTE ON WHEN THIS RUNS: `.github/workflows/e2e.yml` is nightly (`schedule`) +
 * `workflow_dispatch` only — no `push` / `pull_request` (PLA-1046). This spec therefore does
 * NOT gate pull requests; it runs overnight or on a manual dispatch / locally via
 * `pnpm test:e2e`. Treat it as a verification you invoke, not a merge net. The wire-level
 * assertions in `protocol.test.ts` are what run on every PR.
 *
 * Nothing here touches the real network: both image hosts are fulfilled by route handlers, so a
 * CDN outage cannot turn this red. That also makes the negative case observable — CSP blocks the
 * request before it reaches the network layer, so a blocked image's route handler never fires.
 */

/**
 * A representative host a widget might declare via `WidgetDef.resourceDomains`
 * (`packages/mcp/src/tools/widgets.ts`) — no shipped widget currently does. This spec proves the
 * CSP mechanism is enforceable, independent of which widget (if any) declares a host at a given
 * time, so the exact value here is arbitrary.
 */
const ALLOWED_HOST = "https://burningman.widen.net";
const BLOCKED_HOST = "https://cdn.not-declared.example";

/** 1x1 transparent PNG. */
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

/**
 * The policy a host builds from the widget's declared `resourceDomains`. `img-src` is the
 * directive that decides whether a thumbnail renders; `default-src 'none'` makes anything we
 * failed to declare fail loudly rather than inherit a permissive default.
 */
const csp = (imgHosts: string[]) => `default-src 'none'; img-src ${imgHosts.join(" ")}; script-src 'unsafe-inline'`;

const page_ = (body: string) => `<!doctype html><html><head><meta charset="utf-8"></head><body>${body}</body></html>`;

test.describe("widget CSP enforcement", () => {
  test("permits the declared Burning Man asset host and blocks an undeclared one", async ({ page }) => {
    const violations: string[] = [];
    const imageRequests: string[] = [];

    await page.exposeFunction("__recordViolation", (uri: string) => {
      violations.push(uri);
    });

    // Fulfilled locally so the assertions never depend on a third-party CDN being up.
    await page.route(`${ALLOWED_HOST}/**`, async (route) => {
      imageRequests.push(route.request().url());
      await route.fulfill({ status: 200, contentType: "image/png", body: PIXEL });
    });
    await page.route(`${BLOCKED_HOST}/**`, async (route) => {
      imageRequests.push(route.request().url());
      await route.fulfill({ status: 200, contentType: "image/png", body: PIXEL });
    });

    await page.route("https://widget.test/", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "text/html",
        headers: { "Content-Security-Policy": csp([ALLOWED_HOST]) },
        body: page_(`
          <script>
            document.addEventListener("securitypolicyviolation", (e) => {
              window.__recordViolation(e.blockedURI);
            });
          </script>
          <img id="allowed" src="${ALLOWED_HOST}/thumb.png" />
          <img id="blocked" src="${BLOCKED_HOST}/thumb.png" />
        `),
      });
    });

    await page.goto("https://widget.test/");
    await page.waitForLoadState("networkidle");

    // The declared host renders: a decoded image reports a non-zero intrinsic width.
    const allowedWidth = await page.evaluate(
      () => (document.getElementById("allowed") as HTMLImageElement | null)?.naturalWidth ?? 0,
    );
    expect(allowedWidth, `${ALLOWED_HOST} should be permitted by the declared CSP`).toBeGreaterThan(0);

    const blockedWidth = await page.evaluate(
      () => (document.getElementById("blocked") as HTMLImageElement | null)?.naturalWidth ?? 0,
    );
    expect(blockedWidth, `${BLOCKED_HOST} should be blocked by the CSP`).toBe(0);

    // CSP rejects the request before it reaches the network layer, so the undeclared host's
    // route handler must never have fired. Checking the violation event alone would not
    // distinguish "blocked" from "loaded but also reported".
    expect(imageRequests.some((u) => u.startsWith(ALLOWED_HOST))).toBe(true);
    expect(imageRequests.some((u) => u.startsWith(BLOCKED_HOST))).toBe(false);
    expect(violations.some((u) => u.startsWith("https://cdn.not-declared.example") || u === "https")).toBe(true);
  });

  test("blocks the declared host too when resourceDomains is omitted", async ({ page }) => {
    // The regression PLA-1012 fixed: the art widget declared no resourceDomains at all, so the
    // host built a policy with no img-src entry and every thumbnail was refused. This asserts
    // the policy — not the markup — is what decides, so an empty declaration cannot look fine.
    const imageRequests: string[] = [];

    await page.route(`${ALLOWED_HOST}/**`, async (route) => {
      imageRequests.push(route.request().url());
      await route.fulfill({ status: 200, contentType: "image/png", body: PIXEL });
    });

    await page.route("https://widget-nocsp.test/", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "text/html",
        headers: { "Content-Security-Policy": csp(["'none'"]) },
        body: page_(`<img id="thumb" src="${ALLOWED_HOST}/thumb.png" />`),
      });
    });

    await page.goto("https://widget-nocsp.test/");
    await page.waitForLoadState("networkidle");

    const width = await page.evaluate(
      () => (document.getElementById("thumb") as HTMLImageElement | null)?.naturalWidth ?? 0,
    );
    expect(width, "with no declared host, even the real CDN must be refused").toBe(0);
    expect(imageRequests, "CSP should stop the request before the network layer").toHaveLength(0);
  });
});
