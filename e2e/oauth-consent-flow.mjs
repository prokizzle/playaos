/**
 * OAuth consent round trip, end to end (PLA-961 follow-up).
 *
 * Drives a real client through the whole flow against a local Supabase stack:
 *
 *   DCR register -> sign in -> /authorize -> our consent screen -> Approve
 *     -> client callback with ?code -> token exchange -> userinfo
 *
 * WHY THIS IS NOT A VITEST FILE: everything below the consent page is Supabase's OAuth server.
 * The existing unit tests (api/oauth/decision/route.test.ts) mock `@/lib/supabase/server`
 * entirely, so they verify the route's own branching against a fake SDK and cannot tell you
 * whether an authorization code is ever issued, whether the callback receives something usable,
 * or whether the resulting token is accepted. That gap is the reason this exists.
 *
 * Run it with `pnpm test:oauth`, which provisions the stack and the auth app. It is deliberately
 * on-demand rather than CI: it needs Docker plus a Next dev server, and e2e.yml is
 * workflow_dispatch-only.
 *
 * Env (all supplied by scripts/test-oauth-consent.sh):
 *   SUPABASE_URL, AUTH_URL, SERVICE_ROLE_KEY
 */

import { chromium } from "@playwright/test";

import crypto from "node:crypto";
import http from "node:http";

const SUPA = process.env.SUPABASE_URL ?? "http://127.0.0.1:64321";
const AUTH = process.env.AUTH_URL ?? "http://127.0.0.1:3000";
const SERVICE_ROLE_KEY = process.env.SERVICE_ROLE_KEY ?? "";

const CALLBACK_PORT = 9876;
const REDIRECT = `http://127.0.0.1:${CALLBACK_PORT}/callback`;
const EMAIL = `oauth-e2e-${Date.now()}@example.com`;
const PASSWORD = "OauthE2e!2026pass";
const STATE = `state-${crypto.randomUUID()}`;

let failures = 0;
const pass = (m) => console.log(`  \x1b[32mPASS\x1b[0m  ${m}`);
const fail = (m) => {
  failures++;
  console.log(`  \x1b[31mFAIL\x1b[0m  ${m}`);
};
const check = (cond, m) => (cond ? pass(m) : fail(m));
const step = (m) => console.log(`\n\x1b[36m${m}\x1b[0m`);

/**
 * Playwright rejects a navigation that is superseded by a redirect (ERR_ABORTED). That is the
 * normal shape of this flow: /authorize bounces through Supabase to the consent page, and Approve
 * bounces out to the client. Each assertion checks where the browser LANDED, so the interrupted
 * call itself is not interesting — but swallowing it must be deliberate and named, not a bare {}.
 */
const ignoreNavigationAbort = () => undefined;

const b64url = (buf) => buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const verifier = b64url(crypto.randomBytes(32));
const challenge = b64url(crypto.createHash("sha256").update(verifier).digest());

async function main() {
  step("Setup: register a client via DCR and create a confirmed user");

  // Registering via DCR is deliberate: ADR-058 amended ADR-055 to enable it precisely because
  // hosted connectors (ChatGPT) can obtain a client_id no other way, so this is the production
  // path, not a test shortcut. If it is ever turned back off the register call 403s — surface the
  // status and body rather than a bare "none", since the rest of the run then cannot proceed.
  const registration = await fetch(`${SUPA}/auth/v1/oauth/clients/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_name: "PlayaOS OAuth e2e",
      redirect_uris: [REDIRECT],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    }),
  });
  const client = await registration.json().catch(() => ({}));
  check(
    !!client.client_id,
    client.client_id
      ? `DCR issued a client_id (${client.client_id})`
      : `DCR register failed (HTTP ${registration.status}: ${JSON.stringify(client)}). ` +
          "Check auth.oauth_server.allow_dynamic_registration in supabase/config.toml.",
  );
  if (!client.client_id) return;

  // A NEW client each run, so consent is always required. Reusing one silently skips the consent
  // screen, because Supabase remembers a prior grant — which would make this suite pass while
  // never rendering the page it exists to test.
  const created = await fetch(`${SUPA}/auth/v1/admin/users`, {
    method: "POST",
    headers: {
      apikey: SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ email: EMAIL, password: PASSWORD, email_confirm: true }),
  }).then((r) => r.json());
  check(!!created.id, `created a confirmed user (${created.email ?? created.msg ?? "failed"})`);
  if (!created.id) return;

  // Every callback hit is recorded, not just the first: step 6 re-authorizes and needs to wait for
  // the SECOND one. Waiting on a real arrival beats sleeping and hoping it already happened.
  const callbacks = [];
  const cbServer = http.createServer((req, res) => {
    callbacks.push(`http://127.0.0.1:${CALLBACK_PORT}${req.url}`);
    res.writeHead(200, { "Content-Type": "text/html" });
    res.end("<html><body>callback received</body></html>");
  });
  await new Promise((r) => cbServer.listen(CALLBACK_PORT, "127.0.0.1", r));

  /** Resolves with the nth callback URL, or null if it never arrives within the budget. */
  async function waitForCallback(n, timeoutMs = 15_000) {
    const deadline = Date.now() + timeoutMs;
    while (callbacks.length < n && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 100));
    }
    return callbacks[n - 1] ?? null;
  }

  const browser = await chromium.launch();
  const ctx = await browser.newContext();
  const page = await ctx.newPage();

  try {
    step("1. Sign in through the real login UI");
    await page.goto(`${AUTH}/login`, { waitUntil: "domcontentloaded" });
    // Sign-in is client-side (supabase.auth.signInWithPassword behind preventDefault). Filling
    // before hydration means the handler is not attached and the form submits natively, which
    // looks exactly like a credential failure.
    // Wait for React to ATTACH, not for a guessed interval. React tags hydrated DOM nodes with a
    // __reactFiber$ key; until that exists the submit handler is not bound and the form posts
    // natively, which is indistinguishable from a rejected password. A fixed sleep encodes a guess
    // about machine speed — this encodes the actual precondition.
    await page.waitForSelector("#email", { state: "visible" });
    await page.waitForFunction(
      () => {
        const form = document.querySelector("form");
        return !!form && Object.keys(form).some((k) => k.startsWith("__reactFiber$"));
      },
      { timeout: 30_000 },
    );
    await page.fill("#email", EMAIL);
    await page.fill("#password", PASSWORD);
    await page.locator('button[type="submit"]').first().click();

    await page.waitForURL((u) => !u.pathname.endsWith("/login"), { timeout: 20_000 }).catch(ignoreNavigationAbort);
    let cookies = [];
    for (let i = 0; i < 20; i++) {
      cookies = await ctx.cookies(AUTH);
      if (cookies.some((c) => c.name.includes("auth-token"))) break;
      await page.waitForTimeout(500);
    }
    check(
      cookies.some((c) => c.name.includes("auth-token")),
      `session established (${JSON.stringify(cookies.map((c) => c.name))})`,
    );

    // /login/complete issues a client-side redirect to app.{BASE_DOMAIN}. Left pending it fires
    // mid-navigation and aborts the /authorize hop with ERR_ABORTED.
    await page.goto("about:blank");

    step("2. GET /authorize — Supabase should hand off to our consent page");
    const authorizeUrl =
      `${SUPA}/auth/v1/oauth/authorize?client_id=${client.client_id}` +
      `&response_type=code&redirect_uri=${encodeURIComponent(REDIRECT)}` +
      `&scope=${encodeURIComponent("openid profile email")}` +
      `&code_challenge=${challenge}&code_challenge_method=S256&state=${STATE}`;
    await page.goto(authorizeUrl, { waitUntil: "domcontentloaded" }).catch(ignoreNavigationAbort);
    // Not swallowed to hide a failure: on timeout the checks below report the URL actually reached,
    // which is far more diagnostic than a bare "waitForURL exceeded".
    await page
      .waitForURL((u) => u.pathname.includes("/oauth/consent"), { timeout: 20_000 })
      .catch(ignoreNavigationAbort);

    check(page.url().includes("/oauth/consent"), `handed off to the consent page (${page.url().slice(0, 80)})`);
    check(/authorization_id=/.test(page.url()), "carried an authorization_id");

    step("3. The consent screen renders the client and its scopes");
    const text = ((await page.textContent("body")) ?? "").replace(/\s+/g, " ").trim();
    check(!/Authorization failed|Invalid request/i.test(text), "no error state");
    check(text.includes("PlayaOS OAuth e2e"), "names the requesting client");
    check(/Confirm your identity/i.test(text), "lists the granted scopes");

    const buttons = await page.locator("form[action='/api/oauth/decision'] button").allTextContents();
    check(buttons.length === 2, `offers both decisions (${JSON.stringify(buttons)})`);

    step("4. Approve — expect a redirect to the client callback with a code");
    await page
      .locator("form[action='/api/oauth/decision'] button", { hasText: /approve|allow|authorize/i })
      .first()
      .click()
      .catch(ignoreNavigationAbort);

    const callbackUrl = await waitForCallback(1);
    check(!!callbackUrl, `client callback reached (${String(callbackUrl).slice(0, 90)})`);
    if (!callbackUrl) return;

    const cb = new URL(callbackUrl);
    const code = cb.searchParams.get("code");
    check(!!code, "authorization code returned");
    // Without this an attacker-initiated flow could be stitched onto a victim's session.
    check(cb.searchParams.get("state") === STATE, "state round-tripped unmodified");
    if (!code) return;

    step("5. Exchange the code, then use the token");
    const tokenRes = await fetch(`${SUPA}/auth/v1/oauth/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: REDIRECT,
        client_id: client.client_id,
        code_verifier: verifier,
      }),
    });
    const token = await tokenRes.json();
    check(tokenRes.status === 200 && !!token.access_token, `access_token issued (HTTP ${tokenRes.status})`);
    check(!!token.refresh_token, "refresh_token issued");

    if (token.access_token) {
      const info = await fetch(`${SUPA}/auth/v1/oauth/userinfo`, {
        headers: { Authorization: `Bearer ${token.access_token}` },
      });
      const profile = await info.json().catch(() => ({}));
      check(info.status === 200, `userinfo accepts the token (HTTP ${info.status})`);
      // Proves the token belongs to the user who consented, not just that one was minted.
      check(profile.email === EMAIL, `token identifies the consenting user (${profile.email ?? "?"})`);
    }

    step("6. A second authorization for the same client skips consent (prior grant)");
    await page.goto("about:blank");
    await page
      .goto(authorizeUrl.replace(STATE, `${STATE}-again`), { waitUntil: "domcontentloaded" })
      .catch(ignoreNavigationAbort);
    const secondCallback = await waitForCallback(2);
    // Waiting for the second callback is the positive form of this assertion. Sleeping and then
    // checking "the URL is not the consent page" would also pass while the browser sat on
    // about:blank having gone nowhere at all.
    check(!!secondCallback, `re-authorization reached the callback again (${String(secondCallback).slice(0, 70)})`);
    check(!page.url().includes("/oauth/consent"), "re-authorization did not re-prompt for consent");
  } finally {
    await browser.close();
    cbServer.close();
  }
}

await main();
console.log(
  failures === 0 ? "\n\x1b[32mOAuth consent round trip OK\x1b[0m" : `\n\x1b[31m${failures} check(s) failed\x1b[0m`,
);
process.exit(failures === 0 ? 0 : 1);
