import { describe, expect, it, vi } from "vitest";

import {
  artWidget,
  directoryWidget,
  eventsWidget,
  listingsWidget,
  packingWidget,
  type WidgetDef,
  widgetBootstrap,
  widgetResourceMeta,
  widgetToolMeta,
} from "./widgets";
import vm from "node:vm";

const base: WidgetDef = {
  toolName: "t",
  templateUri: "ui://widget/t.html",
  title: "T",
  description: "desc",
  invoking: "…",
  invoked: "done",
  html: "<html></html>",
};

describe("widgetToolMeta", () => {
  it("emits the widget aliases and required OAuth security scheme", () => {
    const meta = widgetToolMeta(base) as {
      ui: { resourceUri: string };
      "openai/outputTemplate": string;
      securitySchemes: unknown;
    };
    expect(meta.ui.resourceUri).toBe("ui://widget/t.html");
    expect(meta["openai/outputTemplate"]).toBe("ui://widget/t.html");
    expect(meta.securitySchemes).toEqual([{ type: "oauth2", scopes: ["openid", "profile", "email"] }]);
  });
});

describe("widgetResourceMeta", () => {
  it("declares CSP on both surfaces when resourceDomains are set", () => {
    const meta = widgetResourceMeta({ ...base, resourceDomains: ["https://cdn.example.com"] }) as {
      ui: { csp: { resourceDomains: string[] } };
      "openai/widgetCSP": { resource_domains: string[] };
    };
    expect(meta.ui.csp.resourceDomains).toEqual(["https://cdn.example.com"]);
    expect(meta["openai/widgetCSP"].resource_domains).toEqual(["https://cdn.example.com"]);
  });

  it("omits CSP keys when the widget loads no external assets", () => {
    const meta = widgetResourceMeta(base);
    expect(meta.ui).toBeUndefined();
    expect(meta["openai/widgetCSP"]).toBeUndefined();
  });

  it("declares the (env-derived) Supabase storage origin for camp logos on the directory widget", () => {
    const meta = widgetResourceMeta(directoryWidget) as { "openai/widgetCSP": { resource_domains: string[] } };
    const domains = meta["openai/widgetCSP"].resource_domains;
    // First is a clean env-derived Supabase origin (not a hardcoded literal).
    expect(domains[0]).toMatch(/^https?:\/\/[^/]+$/);
    // Vercel Blob is the other allowed org-image host (site-images.ts).
    expect(domains).toContain("https://*.public.blob.vercel-storage.com");
  });

  it("leaves the art widget's CSP undeclared pending a confirmed host (PLA-965)", () => {
    expect(artWidget.resourceDomains).toBeUndefined();
  });
});

// A minimal fake `window` for driving the bootstrap in the node test env (no
// jsdom): captures listeners so tests can dispatch synthetic events, and records
// messages posted to the host frame.
function makeFakeWin(opts: { openai?: { toolOutput?: unknown }; hasParent?: boolean }) {
  const listeners: Record<string, ((e: unknown) => void)[]> = {};
  const posted: unknown[] = [];
  const win: Record<string, unknown> = {
    addEventListener: (type: string, fn: (e: unknown) => void) => {
      const existing = listeners[type] ?? [];
      existing.push(fn);
      listeners[type] = existing;
    },
  };
  // A distinct parent frame (portable host) records posts; otherwise parent === self.
  win.parent = opts.hasParent ? { postMessage: (msg: unknown) => posted.push(msg) } : win;
  if (opts.openai) win.openai = opts.openai;
  return {
    win: win as unknown as NonNullable<Parameters<typeof widgetBootstrap>[0]>,
    posted,
    emit: (type: string, e: unknown) => {
      for (const fn of listeners[type] ?? []) fn(e);
    },
  };
}

describe("widgetBootstrap — ChatGPT (window.openai) path", () => {
  it("renders window.openai.toolOutput synchronously and re-renders on set_globals", () => {
    const update = vi.fn();
    const { win, emit } = makeFakeWin({ openai: { toolOutput: { events: [1] } }, hasParent: true });

    widgetBootstrap(win, update);

    expect(update).toHaveBeenCalledWith({ events: [1] });
    emit("openai:set_globals", { detail: { globals: { toolOutput: { events: [2] } } } });
    expect(update).toHaveBeenLastCalledWith({ events: [2] });
  });

  it("ignores set_globals diffs that carry no toolOutput key", () => {
    const update = vi.fn();
    const { win, emit } = makeFakeWin({ openai: { toolOutput: { events: [1] } }, hasParent: true });

    widgetBootstrap(win, update);
    update.mockClear();
    emit("openai:set_globals", { detail: { globals: { theme: "dark" } } });

    expect(update).not.toHaveBeenCalled();
  });

  it("does NOT run the portable handshake when window.openai is present", () => {
    const update = vi.fn();
    const { win, posted } = makeFakeWin({ openai: { toolOutput: {} }, hasParent: true });

    widgetBootstrap(win, update);

    expect(posted).toEqual([]);
  });
});

describe("widgetBootstrap — portable MCP Apps (SEP-1865) path", () => {
  it("posts ui/initialize to the host frame when window.openai is absent", () => {
    const update = vi.fn();
    const { win, posted } = makeFakeWin({ hasParent: true });

    widgetBootstrap(win, update);

    expect(posted).toHaveLength(1);
    expect(posted[0]).toMatchObject({
      jsonrpc: "2.0",
      id: 1,
      method: "ui/initialize",
      params: { protocolVersion: "2026-01-26", appCapabilities: { availableDisplayModes: ["inline"] } },
    });
  });

  it("replies with ui/notifications/initialized after the initialize result", () => {
    const update = vi.fn();
    const { win, posted, emit } = makeFakeWin({ hasParent: true });

    widgetBootstrap(win, update);
    emit("message", { source: win.parent, data: { jsonrpc: "2.0", id: 1, result: { protocolVersion: "2026-01-26" } } });

    expect(posted[1]).toEqual({ jsonrpc: "2.0", method: "ui/notifications/initialized", params: {} });
  });

  it("renders structuredContent from a ui/notifications/tool-result notification", () => {
    const update = vi.fn();
    const { win, emit } = makeFakeWin({ hasParent: true });

    widgetBootstrap(win, update);
    emit("message", {
      source: win.parent,
      data: {
        jsonrpc: "2.0",
        method: "ui/notifications/tool-result",
        params: { content: [{ type: "text", text: "x" }], structuredContent: { events: [1, 2] } },
      },
    });

    expect(update).toHaveBeenCalledWith({ events: [1, 2] });
  });

  it("keeps the last good render when a tool-result reports isError", () => {
    const update = vi.fn();
    const { win, emit } = makeFakeWin({ hasParent: true });

    widgetBootstrap(win, update);
    emit("message", {
      source: win.parent,
      data: { jsonrpc: "2.0", method: "ui/notifications/tool-result", params: { isError: true } },
    });

    expect(update).not.toHaveBeenCalled();
  });

  it("ignores messages whose source is not the host frame (anti-spoof)", () => {
    const update = vi.fn();
    const { win, emit } = makeFakeWin({ hasParent: true });

    widgetBootstrap(win, update);
    emit("message", {
      source: { evil: true },
      data: { jsonrpc: "2.0", method: "ui/notifications/tool-result", params: { structuredContent: { events: [9] } } },
    });

    expect(update).not.toHaveBeenCalled();
  });

  it("ignores non-JSON-RPC messages", () => {
    const update = vi.fn();
    const { win, emit } = makeFakeWin({ hasParent: true });

    widgetBootstrap(win, update);
    emit("message", { source: win.parent, data: { foo: "bar" } });

    expect(update).not.toHaveBeenCalled();
  });
});

/**
 * Runs a widget's inlined <script> the way a host browser would.
 *
 * `mangleName` reproduces production: every consumer re-bundles this package, and
 * `services/api`'s Next build minifies `widgetBootstrap` to a short identifier.
 * `.toString()` then emits that renamed declaration, so any call site written
 * against the original name is a ReferenceError. Asserting on the HTML *text*
 * cannot catch that — the text is identical either way — so this executes it.
 */
function runWidgetScript(
  html: string,
  { mangleName = false, toolOutput = { events: [{ title: "Sunrise Set" }], total: 1 } as unknown } = {},
) {
  const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  if (!script) throw new Error("widget HTML has no <script> to run");
  const source = mangleName ? script.replace(/function widgetBootstrap\b/, "function e") : script;
  if (mangleName && source === script) {
    // Without this the rename can silently match nothing — if a future TS/esbuild target emits the
    // inlined function as an arrow or a differently-named binding, the "survives minification"
    // tests would keep passing while exercising nothing. Fail loudly instead of quietly.
    throw new Error(
      "mangle simulation matched nothing: the inlined script no longer declares `function widgetBootstrap`, " +
        "so these tests would prove nothing. Update the pattern to match how the function is now emitted.",
    );
  }

  const root = { innerHTML: "" };
  const sandbox = {
    document: { getElementById: () => root },
    window: {
      // ChatGPT path: the host hands the result over synchronously.
      openai: { toolOutput },
      // The bootstrap subscribes to openai:set_globals; this run only asserts the initial render.
      addEventListener: () => undefined,
    },
  };
  vm.runInNewContext(source, sandbox);
  return root;
}

describe("widgetHtml embeds the dual-mode bridge", () => {
  it("inlines the portable ui/initialize handshake in every widget", () => {
    for (const w of [eventsWidget, artWidget, directoryWidget, packingWidget, listingsWidget]) {
      expect(w.html).toContain("ui/initialize");
      expect(w.html).toContain("ui/notifications/tool-result");
    }
  });

  it("actually renders when executed, rather than merely containing the right strings", () => {
    expect(runWidgetScript(eventsWidget.html).innerHTML).toContain("Sunrise Set");
  });

  it("executes in every widget, not just the one with a fixture", () => {
    // The shell is shared but each widget injects its own renderFn, so a per-widget identifier
    // collision with `bootstrap`/`update`/`esc` would break only that one. An empty payload is
    // enough: the failure this guards against happens at the bootstrap call, before render, and
    // `update` already swallows render errors to keep the last good frame.
    for (const w of [eventsWidget, artWidget, directoryWidget, packingWidget, listingsWidget]) {
      expect(() => runWidgetScript(w.html, { toolOutput: {}, mangleName: true }), w.toolName).not.toThrow();
    }
  });

  it("still renders when the bundler renames the inlined function", () => {
    // The production failure: the emitted script declared `function e(...)` and called
    // `widgetBootstrap(...)`, so every widget threw "widgetBootstrap is not defined" —
    // green locally, dead in prod. The call site must not depend on that name.
    expect(runWidgetScript(eventsWidget.html, { mangleName: true }).innerHTML).toContain("Sunrise Set");
  });
});
