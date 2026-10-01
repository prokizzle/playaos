import {
  registerCampAdminTools,
  registerCampReadTools,
  registerCampWriteTools,
  registerPublicReadTools,
  registerPublicTools,
  registerPublicWriteTools,
} from "@playaos/mcp";
import { createMcpHandler } from "mcp-handler";
import { beforeAll, describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Couples the published connector descriptors to the tools the server actually registers
 * (PLA-1043).
 *
 * Nothing read these files, so they drifted in every direction at once. Found by inspection:
 *
 *   - `playaos-public.connector.json` declared `"authentication": {"type": "none"}` and its
 *     description said "No account required", months after the server became account-required.
 *     Every method — including `initialize` — returns 401 in production.
 *   - It listed 8 of 20 tools; the ChatGPT descriptor listed 16 of 20.
 *   - Both had `iconUrl: null` and `privacyPolicyUrl: null` while both assets were live.
 *
 * These descriptors are what a directory reviewer reads. A tool list that under-reports by
 * half, or an auth model that says "none" when the answer is OAuth, is a submission that gets
 * rejected — or worse, accepted and then misrepresents the product to users.
 */

/**
 * Walk up to the workspace root rather than counting `..` segments. Counting is what broke the
 * first version of this file (and of `protocol.test.ts`): a miscount resolves to a directory
 * that simply has no `docs/`, and the failure reads as a missing descriptor rather than a
 * pathing bug.
 */
function workspaceRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 10; i++) {
    try {
      readFileSync(join(dir, "pnpm-workspace.yaml"));
      return dir;
    } catch {
      dir = resolve(dir, "..");
    }
  }
  throw new Error("could not locate the workspace root (no pnpm-workspace.yaml found walking up)");
}

const connectorsDir = join(workspaceRoot(), "docs/connectors");

/**
 * The per-tool label a directory renders next to each capability. `"anonymous"` on five of
 * these is what made the Claude descriptor claim an account-free surface, so it is asserted
 * rather than merely corrected — dropping it from this type is how the first version of this
 * file let the exact regression it exists to prevent slip through.
 */
const EXPECTED_TOOL_AUTH = "oauth|pk_user_";

interface Descriptor {
  termsOfServiceUrl?: string | null;
  supportUrl?: string | null;
  websiteUrl?: string | null;
  tools: { name: string; title: string; auth: string }[];
  authentication: { type: string; accountRequired?: boolean; authenticatedTools?: string[] };
  iconUrl: string | null;
  privacyPolicyUrl: string | null;
}

const read = (name: string) => JSON.parse(readFileSync(join(connectorsDir, name), "utf8")) as Descriptor;

const DESCRIPTORS = [
  { file: "playaos-public.chatgpt-app.json", label: "ChatGPT app" },
  { file: "playaos-public.connector.json", label: "Claude connector" },
] as const;

/** Every tool the hosted server registers, read over the real protocol rather than guessed. */
let registered: string[] = [];

beforeAll(async () => {
  const handler = createMcpHandler((server) => {
    registerPublicTools(server);
    registerPublicWriteTools(server);
    registerPublicReadTools(server);
    registerCampAdminTools(server);
    registerCampReadTools(server);
    registerCampWriteTools(server);
  });

  const res = await handler(
    new Request("https://api.playaos.app/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    }),
  );
  // Every failure below is diagnosed rather than allowed to surface as a TypeError. This runs in
  // `beforeAll`, so a bare `env.result.tools` on an error envelope takes all 18 tests down with
  // "cannot read properties of undefined" — which says nothing about what actually went wrong.
  if (res.status !== 200) throw new Error(`tools/list returned HTTP ${res.status}, expected 200`);

  const body = await res.text();
  const line = body.split("\n").find((l) => l.startsWith("data: "));
  if (!line) throw new Error(`tools/list returned no SSE data frame: ${body.slice(0, 200)}`);

  const env = JSON.parse(line.slice("data: ".length)) as {
    result?: { tools?: { name: string }[] };
    error?: { code: number; message: string };
  };
  if (env.error) throw new Error(`tools/list returned a JSON-RPC error: ${env.error.code} ${env.error.message}`);
  if (!env.result?.tools) throw new Error(`tools/list returned no tools array: ${line.slice(0, 200)}`);

  registered = env.result.tools.map((t) => t.name).sort();
  expect(registered.length, "expected the server to register tools").toBeGreaterThan(0);
});

describe.each(DESCRIPTORS)("$label descriptor", ({ file }) => {
  it("lists exactly the tools the server registers", () => {
    const listed = read(file)
      .tools.map((t) => t.name)
      .sort();
    // Both directions matter: a missing tool under-sells the app to a reviewer, and a listed
    // tool that no longer exists is a promise the server cannot keep.
    expect(listed).toEqual(registered);
  });

  it("gives every tool a non-empty title", () => {
    for (const tool of read(file).tools) {
      expect(tool.title?.trim(), `${tool.name} title`).toBeTruthy();
    }
  });

  it("labels every tool as authenticated, never anonymous", () => {
    for (const tool of read(file).tools) {
      // Five tools in the Claude descriptor carried `"auth": "anonymous"`, which is what a
      // directory renders beside the capability. Asserting the label — not just the top-level
      // authentication block — is what makes the per-tool claim non-regressable.
      expect(tool.auth, `${tool.name} auth label`).toBe(EXPECTED_TOOL_AUTH);
    }
  });

  it("mentions anonymous access nowhere in the descriptor", () => {
    // A whole-file sweep, because the falsehood previously appeared in three different shapes:
    // the authentication type, the human description, and the per-tool labels.
    const raw = readFileSync(join(connectorsDir, file), "utf8");
    expect(raw, `${file} still mentions anonymous access`).not.toMatch(/anonymous|no account required/i);
  });

  it("does not claim the endpoint is unauthenticated", () => {
    const auth = read(file).authentication;
    // Verified against production: POST initialize, tools/list and resources/list, and GET /mcp
    // all return 401 without a bearer. There is no anonymous surface to describe.
    expect(auth.type, "authentication.type").not.toBe("none");
    expect(auth.type).toBe("oauth2");
    expect(auth.accountRequired, "accountRequired").toBe(true);
  });

  it("declares the submission URLs that both directories require", () => {
    const d = read(file);
    // Left null through several submission-readiness passes while both assets were already
    // serving 200. A reviewer hitting a null icon is an avoidable rejection.
    expect(d.iconUrl, "iconUrl").toBe("https://playaos.app/icon-512.png");
    expect(d.privacyPolicyUrl, "privacyPolicyUrl").toBe("https://playaos.app/privacy");
  });

  it("publishes legal and MCP/OAuth links in the non-redirecting form (PLA-1235)", () => {
    // The apex `playaos.app` serves 200; `www.playaos.app` 307-redirects to it. A published URL
    // pointing at the redirecting `www.` form is a compatibility hazard: MCP/OAuth clients are
    // not required to follow redirects (many reject them outright, and an OAuth client must not
    // chase a resource identifier across origins), and a directory reviewer expects a canonical
    // URL. The published surface must therefore only ever use the non-redirecting hosts: the
    // apex `playaos.app` for legal/marketing links, and `api.playaos.app` for the MCP endpoint
    // and OAuth protected-resource metadata.
    const raw = readFileSync(join(connectorsDir, file), "utf8");
    expect(raw, `${file} publishes a redirecting www. URL`).not.toContain("www.");

    const d = read(file);
    for (const [label, value] of [
      ["privacyPolicyUrl", d.privacyPolicyUrl],
      ["termsOfServiceUrl", d.termsOfServiceUrl],
      ["supportUrl", d.supportUrl],
      ["websiteUrl", d.websiteUrl],
      ["iconUrl", d.iconUrl],
    ] as const) {
      if (value) expect(new URL(value).hostname, `${label} must use the apex host`).toBe("playaos.app");
    }
  });
});

describe("ChatGPT app descriptor", () => {
  it("marks every registered tool as authenticated", () => {
    const listed = read("playaos-public.chatgpt-app.json").authentication.authenticatedTools ?? [];
    // A tool omitted here reads as anonymous to a reviewer, which is the exact misreading the
    // hosted server must not invite — the data is public, the access is not.
    expect([...listed].sort()).toEqual(registered);
  });
});

describe("connector prose", () => {
  it.each(["README.md", "claude.md", "chatgpt.md"])("%s does not describe anonymous access", (file) => {
    const text = readFileSync(join(connectorsDir, file), "utf8");
    // "no account is required", "Read (anonymous)" and "anonymous, stateless public MCP server"
    // all shipped simultaneously while every call 401'd.
    expect(text, `${file} still describes anonymous access`).not.toMatch(/no account is required|anonymous/i);
  });

  it.each(["claude.md", "chatgpt.md"])("%s does not claim the privacy route is missing", (file) => {
    const text = readFileSync(join(connectorsDir, file), "utf8");
    // /privacy has returned 200 for some time; the checklists still called it absent.
    expect(text).not.toMatch(/no privacy route exists/i);
  });
});

describe("ChatGPT descriptor carries every URL OpenAI requires", () => {
  // "The four listing URLs (website, privacy policy, terms, and support) are optional for
  // skills-only plugins and REQUIRED for MCP-backed plugins."
  // — https://developers.openai.com/plugins/deploy/submission-errors
  // PlayaOS is MCP-backed, so all four are mandatory. They must also be HTTPS and <= 1024
  // chars, which the same page enforces as `plugin_*_url_format` / `_too_long` errors.
  const d = () => read("playaos-public.chatgpt-app.json") as unknown as Record<string, string | null>;

  it.each(["websiteUrl", "privacyPolicyUrl", "termsOfServiceUrl", "supportUrl"])("declares %s", (key) => {
    const value = d()[key];
    expect(value, `${key} is required for an MCP-backed plugin`).toBeTruthy();
    expect(value as string, `${key} must be HTTPS`).toMatch(/^https:\/\//);
    expect((value as string).length, `${key} exceeds the 1024-char limit`).toBeLessThanOrEqual(1024);
  });
});
