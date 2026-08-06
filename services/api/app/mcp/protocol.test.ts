import {
  registerCampAdminTools,
  registerCampReadTools,
  registerCampWriteTools,
  registerPublicReadTools,
  registerPublicTools,
  registerPublicWriteTools,
} from "@playaos/mcp";
import { createMcpHandler } from "mcp-handler";
import { describe, expect, it } from "vitest";

import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Drives the REAL MCP server over the REAL wire (PLA-1042).
 *
 * Everything else that touches this surface stops short of the protocol:
 *
 *   - `route.test.ts` mocks BOTH `mcp-handler` and `@playaos/mcp`, so it proves the route wires
 *     two mocks together and nothing about protocol behaviour.
 *   - `packages/mcp`'s tool tests build a real `McpServer` but reach into the private
 *     `server._registeredTools` map, which bypasses transport, JSON-RPC framing and
 *     serialization entirely.
 *
 * Neither can catch a resource that is registered but not *discoverable*, a `_meta` block that
 * does not survive serialization, or a served mimeType that disagrees with the declared one —
 * the failures that make a widget silently not render in a host. This file closes that gap by
 * speaking JSON-RPC to a handler built exactly the way `route.ts` builds it.
 *
 * Nothing here is mocked. `mcp-handler` and `@playaos/mcp` are the things under test, and
 * `@playa-os/db` needs no stub because none of the methods exercised below reach a tool handler:
 * registration imports the query helpers but does not call them, and discovery (`resources/list`,
 * `resources/read`, `tools/list`) is pure metadata. `tools/call` is deliberately covered only for
 * its protocol-level error path, which is rejected on arguments before any query runs — see the
 * note on that test.
 */

const SKYBRIDGE_MIME = "text/html+skybridge";
const MCP_APP_MIME = "text/html;profile=mcp-app";

/**
 * The handler as `app/mcp/route.ts` constructs it, minus `withMcpAuth`. Auth is a separate
 * concern already covered by `route.test.ts`; wrapping it here would mean every request 401s
 * before reaching the protocol layer this file exists to exercise.
 *
 * All six registrars, in route.ts's order — not just the public ones. Registering a subset would
 * quietly shrink what the "every tool declares securitySchemes" and "every output template is
 * served" assertions below actually cover, which is the opposite of this file's purpose.
 */
const REGISTRARS = {
  registerPublicTools,
  registerPublicWriteTools,
  registerPublicReadTools,
  registerCampAdminTools,
  registerCampReadTools,
  registerCampWriteTools,
};

const handler = createMcpHandler((server) => {
  for (const register of Object.values(REGISTRARS)) register(server);
});

interface JsonRpcEnvelope {
  result?: Record<string, unknown>;
  error?: { code: number; message: string };
}

/**
 * The transport answers with SSE framing (`event: message\ndata: {...}`) rather than a plain JSON
 * body, even for a single response — so a test that did `await res.json()` would throw. Parsing
 * the frame is part of proving the real transport is in play.
 */
async function rpc(method: string, params?: Record<string, unknown>, id = 1): Promise<JsonRpcEnvelope> {
  const res = await handler(
    new Request("https://api.playaos.app/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id, method, ...(params ? { params } : {}) }),
    }),
  );
  expect(res.status, `${method} HTTP status`).toBe(200);

  const body = await res.text();
  const line = body.split("\n").find((l) => l.startsWith("data: "));
  if (!line) throw new Error(`${method}: no SSE data frame in response: ${body.slice(0, 200)}`);
  return JSON.parse(line.slice("data: ".length)) as JsonRpcEnvelope;
}

interface ResourceEntry {
  uri: string;
  name: string;
  mimeType?: string;
  _meta?: Record<string, unknown>;
}

interface ToolEntry {
  name: string;
  description?: string;
  inputSchema?: unknown;
  _meta?: Record<string, unknown>;
}

/**
 * Walk up to the workspace root rather than counting `..` segments — a miscount silently
 * resolves to a directory with no `packages/mcp`, making the staleness check below pass
 * vacuously against two zeroes. (It did, on the first attempt.)
 */
function workspaceRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 10; i++) {
    try {
      statSync(join(dir, "pnpm-workspace.yaml"));
      return dir;
    } catch {
      dir = resolve(dir, "..");
    }
  }
  throw new Error("could not locate the workspace root (no pnpm-workspace.yaml found walking up)");
}

/** Newest mtime under a directory tree, or 0 when it does not exist. */
function newestMtime(dir: string): number {
  let newest = 0;
  const walk = (current: string) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else newest = Math.max(newest, statSync(full).mtimeMs);
    }
  };
  try {
    walk(dir);
  } catch {
    return 0;
  }
  return newest;
}

describe("MCP server over real JSON-RPC", () => {
  /**
   * `@playaos/mcp` resolves through its package exports to `dist/index.js`, so this file
   * exercises the BUILT package, not `packages/mcp/src`. Edit a widget without rebuilding and
   * every assertion below happily validates the previous build — a false green, which is the
   * exact failure mode this file exists to eliminate.
   *
   * CI is safe (the Unit Tests job runs `pnpm build:packages` before `pnpm test:coverage`), so
   * this only ever fires locally. It turns a baffling assertion mismatch into an instruction.
   */
  it("is running against a freshly built @playaos/mcp", () => {
    const repoRoot = workspaceRoot();
    const src = newestMtime(join(repoRoot, "packages/mcp/src"));
    const dist = newestMtime(join(repoRoot, "packages/mcp/dist"));

    // Guards the guard: if either path is wrong, both read 0 and `dist >= src` is vacuously true.
    expect(src, "packages/mcp/src should contain files").toBeGreaterThan(0);
    expect(dist, "packages/mcp/dist should contain files").toBeGreaterThan(0);
    expect(
      dist >= src,
      "packages/mcp/dist is older than packages/mcp/src — this test would validate the previous " +
        "build. Run `pnpm --filter @playaos/mcp build` (or `pnpm build:packages`) and re-run.",
    ).toBe(true);
  });

  it("completes the initialize handshake and advertises the capabilities widgets need", async () => {
    const { result } = await rpc("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "protocol-test", version: "1.0.0" },
    });

    expect(result?.protocolVersion).toBeTruthy();
    // A host that sees no `resources` capability never calls resources/list, so no widget
    // template is ever fetched and every tool result renders as raw JSON.
    const capabilities = result?.capabilities as Record<string, unknown> | undefined;
    expect(capabilities?.resources, "resources capability").toBeTruthy();
    expect(capabilities?.tools, "tools capability").toBeTruthy();
  });

  describe("resources/list", () => {
    it("makes every widget discoverable under BOTH host mime types", async () => {
      const { result } = await rpc("resources/list");
      const resources = (result?.resources ?? []) as ResourceEntry[];
      expect(resources.length).toBeGreaterThan(0);

      const widgets = resources.filter((r) => r.uri.startsWith("ui://widget/"));
      const skybridge = widgets.filter((r) => r.mimeType === SKYBRIDGE_MIME);
      const mcpApp = widgets.filter((r) => r.mimeType === MCP_APP_MIME);

      // Each widget is registered twice, once per host family. If the two counts diverge, one
      // family lost a widget — invisible to that host, with nothing failing anywhere else.
      expect(skybridge.length).toBeGreaterThan(0);
      expect(mcpApp.length, "one mcp-app twin per skybridge resource").toBe(skybridge.length);

      // The portable twin's URI is derived, so a naming regression shows up as a missing pair.
      for (const r of skybridge) {
        const twin = r.uri.replace(/\.html$/, ".mcp-app.html");
        expect(
          mcpApp.some((m) => m.uri === twin),
          `no ${MCP_APP_MIME} twin at ${twin}`,
        ).toBe(true);
      }
    });

    it("carries widget CSP on both the portable and the ChatGPT surface", async () => {
      const { result } = await rpc("resources/list");
      const resources = (result?.resources ?? []) as ResourceEntry[];

      // The art widget loads external thumbnails, so it must declare resourceDomains (PLA-1012).
      const art = resources.find((r) => r.uri === "ui://widget/playa-art.html");
      expect(art, "art widget resource").toBeTruthy();

      const meta = art?._meta as
        | {
            ui?: { csp?: { resourceDomains?: string[] } };
            "openai/widgetCSP"?: { resource_domains?: string[] };
          }
        | undefined;

      // Both keys must survive JSON serialization across the wire. A `_meta` block that exists
      // in memory but is dropped in transit blocks every image with no server-side symptom.
      const portable = meta?.ui?.csp?.resourceDomains;
      const chatgpt = meta?.["openai/widgetCSP"]?.resource_domains;
      expect(portable, "_meta.ui.csp.resourceDomains").toEqual(["https://burningman.widen.net"]);
      expect(chatgpt, '_meta["openai/widgetCSP"].resource_domains').toEqual(portable);
    });
  });

  describe("resources/read", () => {
    it("serves each widget under the mimeType it was advertised with", async () => {
      const { result: listed } = await rpc("resources/list");
      const widgets = ((listed?.resources ?? []) as ResourceEntry[]).filter((r) => r.uri.startsWith("ui://widget/"));

      for (const widget of widgets) {
        const { result } = await rpc("resources/read", { uri: widget.uri }, 2);
        const contents = (result?.contents ?? []) as { uri: string; mimeType?: string; text?: string }[];
        expect(contents, `${widget.uri} contents`).toHaveLength(1);

        // A conforming host rejects a resource at READ time when the served type differs from
        // the advertised one — the reference host throws outright. Discovery succeeding is not
        // enough; these two fields have to agree.
        expect(contents[0].mimeType, `${widget.uri} served mimeType`).toBe(widget.mimeType);
        expect(contents[0].uri, `${widget.uri} self-reported uri`).toBe(widget.uri);
        expect(contents[0].text ?? "", `${widget.uri} html`).toContain("<!doctype html>");
      }
    });

    it("serves byte-identical HTML to both host families", async () => {
      const skybridgeUri = "ui://widget/playa-art.html";
      const mcpAppUri = "ui://widget/playa-art.mcp-app.html";

      const [a, b] = await Promise.all([
        rpc("resources/read", { uri: skybridgeUri }, 3),
        rpc("resources/read", { uri: mcpAppUri }, 4),
      ]);

      const textOf = (env: JsonRpcEnvelope) => ((env.result?.contents ?? []) as { text?: string }[])[0]?.text;
      // One widget, two wrappers — a divergence here means the two hosts render different UIs.
      expect(textOf(a)).toBe(textOf(b));
    });
  });

  describe("tools/list", () => {
    it("exposes tools with descriptions and input schemas", async () => {
      const { result } = await rpc("tools/list");
      const tools = (result?.tools ?? []) as ToolEntry[];
      expect(tools.length).toBeGreaterThan(0);

      for (const tool of tools) {
        // A directory reviewer and an LLM both pick tools by description; a blank one is unusable.
        expect(tool.description, `${tool.name} description`).toBeTruthy();
        expect(tool.inputSchema, `${tool.name} inputSchema`).toBeTruthy();
      }
    });

    it("declares the OAuth security scheme on every tool", async () => {
      const { result } = await rpc("tools/list");
      const tools = (result?.tools ?? []) as ToolEntry[];

      for (const tool of tools) {
        const schemes = (tool._meta as { securitySchemes?: { type?: string; scopes?: string[] }[] } | undefined)
          ?.securitySchemes;
        // Every hosted tool requires an account. A tool that loses its scheme looks anonymous to
        // a host, which is exactly the misreading the hosted server must not invite.
        expect(schemes, `${tool.name} securitySchemes`).toEqual([
          { type: "oauth2", scopes: ["openid", "profile", "email"] },
        ]);
      }
    });

    it("binds widget-backed tools to a template that resources/list actually serves", async () => {
      const [{ result: toolResult }, { result: resourceResult }] = await Promise.all([
        rpc("tools/list"),
        rpc("resources/list", undefined, 5),
      ]);
      const tools = (toolResult?.tools ?? []) as ToolEntry[];
      const uris = new Set(((resourceResult?.resources ?? []) as ResourceEntry[]).map((r) => r.uri));

      for (const tool of tools) {
        const meta = tool._meta as { "openai/outputTemplate"?: string; ui?: { resourceUri?: string } } | undefined;
        const chatgptTemplate = meta?.["openai/outputTemplate"];
        const portableTemplate = meta?.ui?.resourceUri;
        if (!chatgptTemplate && !portableTemplate) continue;

        // A tool pointing at a template nobody serves renders nothing, and the host reports no
        // error — it simply falls back to showing the raw structured result.
        if (chatgptTemplate) {
          expect(uris.has(chatgptTemplate), `${tool.name} outputTemplate ${chatgptTemplate} not served`).toBe(true);
        }
        if (portableTemplate) {
          expect(uris.has(portableTemplate), `${tool.name} ui.resourceUri ${portableTemplate} not served`).toBe(true);
        }
      }
    });
  });

  it("registers exactly the tool sets route.ts registers", () => {
    // The drift this catches was real: this file first registered only `registerPublicTools`,
    // which silently narrowed every "for each tool" assertion above from 20 tools to 11 — and
    // the nine it skipped are the authenticated write/camp tools, where a missing security
    // scheme matters most. Comparing against route.ts's source keeps the two in step.
    const routeSource = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "route.ts"), "utf8");
    const inRoute = [...routeSource.matchAll(/^\s*(register\w+Tools)\(server\);$/gm)].map((m) => m[1]).sort();
    // Read off REGISTRARS, which is also what builds the handler — NOT a hand-copied list.
    // A duplicated list made this assertion vacuous on the first attempt: dropping a registrar
    // from the handler left the literal untouched, so the guard kept passing.
    const here = Object.keys(REGISTRARS).sort();

    expect(inRoute.length, "no register*Tools calls found in route.ts — did the pattern change?").toBeGreaterThan(0);
    expect(inRoute).toEqual(here);
  });

  describe("tools/call", () => {
    it("rejects an unknown tool with a JSON-RPC error", async () => {
      const env = await rpc("tools/call", { name: "playaos_not_a_real_tool", arguments: {} }, 7);
      expect(env.error, "expected a JSON-RPC error for an unknown tool").toBeTruthy();
    });

    it("rejects invalid arguments in the protocol layer, before the handler runs", async () => {
      // `limit` is numeric, so a string must be refused by schema validation.
      //
      // Asserting merely "errored" would be vacuous, and was: with no database reachable here, a
      // VALID call also comes back `isError: true` — with "Internal error" from the handler. The
      // distinction that matters is WHERE it failed, so match the validation message itself.
      const env = await rpc("tools/call", { name: "playaos_list_events", arguments: { limit: "not-a-number" } }, 8);
      const text = ((env.result?.content ?? []) as { text?: string }[])[0]?.text ?? "";

      expect(env.result?.isError, "invalid arguments must not report success").toBe(true);
      expect(text, "should fail schema validation, not inside the handler").toContain("Input validation error");
      expect(text).toContain("expected number, received string");
    });
  });

  it("returns a JSON-RPC error for an unknown resource rather than throwing", async () => {
    const env = await rpc("resources/read", { uri: "ui://widget/does-not-exist.html" }, 6);
    // The transport must translate a miss into a protocol error; an unhandled throw would
    // surface as a 500 and take the whole session down.
    expect(env.error, "expected a JSON-RPC error").toBeTruthy();
  });
});
