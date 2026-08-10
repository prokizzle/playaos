import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ALL_WIDGETS,
  artWidget,
  callHostTool,
  directoryWidget,
  eventsWidget,
  mcpAppTemplateUri,
  packingItemWidget,
  registerWidgetResource,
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
  // The two surfaces deliberately point at DIFFERENT resources: each host family
  // only accepts one mimeType, so each is sent to the twin carrying its own.
  it("points each host surface at the resource carrying its mimeType", () => {
    const meta = widgetToolMeta(base) as {
      ui: { resourceUri: string };
      "openai/outputTemplate": string;
      securitySchemes: unknown;
      "openai/widgetAccessible": boolean;
    };
    expect(meta.ui.resourceUri).toBe("ui://widget/t.mcp-app.html");
    expect(meta["openai/outputTemplate"]).toBe("ui://widget/t.html");
    expect(meta.securitySchemes).toEqual([{ type: "oauth2", scopes: ["openid", "profile", "email"] }]);
    expect(meta["openai/widgetAccessible"]).toBe(false);
  });

  it("marks interactive widgets as widgetAccessible for callTool", () => {
    const meta = widgetToolMeta(packingItemWidget, { interactive: true }) as {
      "openai/widgetAccessible": boolean;
      "openai/outputTemplate": string;
    };
    expect(meta["openai/widgetAccessible"]).toBe(true);
    expect(meta["openai/outputTemplate"]).toBe("ui://widget/playa-packing-item.html");
  });
});

describe("callHostTool", () => {
  it("rejects when the host has no callTool", async () => {
    await expect(callHostTool({ openai: { toolOutput: {} } }, "t", {})).rejects.toThrow(/ChatGPT Apps host/);
  });

  it("delegates to window.openai.callTool", async () => {
    const callTool = vi.fn().mockResolvedValue({ ok: true });
    await expect(
      callHostTool({ openai: { callTool } }, "playaos_set_packing_item_status", { slug: "x", status: "have" }),
    ).resolves.toEqual({
      ok: true,
    });
    expect(callTool).toHaveBeenCalledWith("playaos_set_packing_item_status", { slug: "x", status: "have" });
  });
});

describe("mcpAppTemplateUri", () => {
  it("derives the portable twin from the ChatGPT template URI", () => {
    expect(mcpAppTemplateUri(base)).toBe("ui://widget/t.mcp-app.html");
    expect(mcpAppTemplateUri(eventsWidget)).toBe("ui://widget/playa-events.mcp-app.html");
  });

  it("never collides with the ChatGPT URI", () => {
    for (const w of ALL_WIDGETS) expect(mcpAppTemplateUri(w)).not.toBe(w.templateUri);
  });

  // Returning the URI unchanged would point both registrations at the same URI,
  // so the second would overwrite the first and the widget would be served under
  // a single mimeType again — silently.
  it("throws rather than returning a colliding URI when templateUri is not .html", () => {
    expect(() => mcpAppTemplateUri({ ...base, templateUri: "ui://widget/t" })).toThrow(/must end in \.html/);
    expect(() => mcpAppTemplateUri({ ...base, templateUri: "ui://widget/t.htm" })).toThrow(/must end in \.html/);
    expect(() => mcpAppTemplateUri({ ...base, templateUri: "ui://widget/t.html?v=1" })).toThrow(/must end in \.html/);
  });
});

describe("registerWidgetResource", () => {
  type Registration = {
    name: string;
    uri: string;
    declaredMime: string;
    read: (u: URL) => Promise<{ contents: { uri: string; mimeType: string; text: string }[] }>;
  };

  function captureRegistrations(widget: WidgetDef): Registration[] {
    const calls: Registration[] = [];
    const server = {
      registerResource: (name: string, uri: string, config: { mimeType: string }, read: Registration["read"]) => {
        calls.push({ name, uri, declaredMime: config.mimeType, read });
      },
    };
    registerWidgetResource(server as unknown as Parameters<typeof registerWidgetResource>[0], widget);
    return calls;
  }

  /** The declared mimeType and the SERVED one are separate fields; hosts read the served one. */
  async function served(reg: Registration) {
    const { contents } = await reg.read(new URL(reg.uri));
    return contents[0];
  }

  it("registers the same HTML twice, once per host family", async () => {
    const calls = captureRegistrations(eventsWidget);
    expect(calls).toHaveLength(2);

    const [skybridgeReg, mcpAppReg] = calls;
    const skybridge = { ...skybridgeReg, ...(await served(skybridgeReg)) };
    const mcpApp = { ...mcpAppReg, ...(await served(mcpAppReg)) };

    expect(skybridge.uri).toBe(eventsWidget.templateUri);
    expect(skybridge.declaredMime).toBe("text/html+skybridge");
    expect(skybridge.mimeType).toBe("text/html+skybridge");

    expect(mcpApp.uri).toBe("ui://widget/playa-events.mcp-app.html");
    expect(mcpApp.declaredMime).toBe("text/html;profile=mcp-app");
    expect(mcpApp.mimeType).toBe("text/html;profile=mcp-app");

    // Identical HTML is the whole point — one widget, two wrappers.
    expect(mcpApp.text).toBe(skybridge.text);
    expect(skybridge.text).toBe(eventsWidget.html);
  });

  it("gives the two resources distinct names so neither overwrites the other", () => {
    const calls = captureRegistrations(eventsWidget);
    expect(new Set(calls.map((c) => c.name)).size).toBe(2);
  });

  it("registers both resources for every widget the server exposes", async () => {
    for (const w of ALL_WIDGETS) {
      const calls = captureRegistrations(w);
      expect(
        calls.map((c) => c.declaredMime),
        w.toolName,
      ).toEqual(["text/html+skybridge", "text/html;profile=mcp-app"]);
      // The served mimeType must match the declared one on both, or a host that
      // discovered the resource still rejects it at read time.
      for (const reg of calls) expect((await served(reg)).mimeType, `${w.toolName} ${reg.uri}`).toBe(reg.declaredMime);
    }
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

  it("omits CSP keys when the widget loads no external assets, but still emits portable hints", () => {
    const meta = widgetResourceMeta(base) as { ui: { prefersBorder: boolean; csp?: unknown } };
    expect(meta.ui).toEqual({ prefersBorder: true });
    expect(meta.ui.csp).toBeUndefined();
    expect(meta["openai/widgetCSP" as keyof typeof meta]).toBeUndefined();
  });

  it("emits prefersBorder on the portable surface for every widget", () => {
    for (const w of ALL_WIDGETS) {
      const meta = widgetResourceMeta(w) as { ui: { prefersBorder: boolean } };
      expect(meta.ui.prefersBorder, w.toolName).toBe(true);
    }
  });

  it("declares the (env-derived) Supabase storage origin for camp logos on the directory widget", () => {
    const meta = widgetResourceMeta(directoryWidget) as { "openai/widgetCSP": { resource_domains: string[] } };
    const domains = meta["openai/widgetCSP"].resource_domains;
    // First is a clean env-derived Supabase origin (not a hardcoded literal).
    expect(domains[0]).toMatch(/^https?:\/\/[^/]+$/);
    // Vercel Blob is the other allowed org-image host (site-images.ts).
    expect(domains).toContain("https://*.public.blob.vercel-storage.com");
  });

  it("declares the Burning Man asset host for art thumbnails on both CSP surfaces (PLA-1012)", () => {
    const meta = widgetResourceMeta(artWidget) as {
      ui: { csp: { resourceDomains: string[] } };
      "openai/widgetCSP": { resource_domains: string[] };
    };
    // Both surfaces read the same `resourceDomains` field, so asserting each
    // separately is what proves a regression in `widgetResourceMeta` can't
    // silently drop one host family's CSP.
    expect(meta.ui.csp.resourceDomains).toEqual(["https://burningman.widen.net"]);
    expect(meta["openai/widgetCSP"].resource_domains).toEqual(["https://burningman.widen.net"]);
  });

  it("keeps unapproved art thumbnail hosts out of the allowlist", () => {
    const domains = artWidget.resourceDomains ?? [];
    // A wildcard would re-open the hole this issue closed: any host under the
    // pattern would load without anyone deciding to trust it.
    for (const d of domains) expect(d).not.toContain("*");
    // Every entry is a bare https origin, so a host that is not listed —
    // including a future CDN the ingest silently switches to — is not permitted.
    // `new URL(d).origin === d` rather than a regex: it also rejects a trailing
    // path, query or fragment, which a character-class pattern lets through.
    for (const d of domains) {
      expect(new URL(d).origin, d).toBe(d);
      expect(new URL(d).protocol, d).toBe("https:");
    }
    expect(domains).not.toContain("https://evil.example.com");
  });
});

// A minimal fake `window` for driving the bootstrap in the node test env (no
// jsdom): captures listeners so tests can dispatch synthetic events, and records
// messages posted to the host frame.
function makeFakeWin(opts: {
  openai?: { toolOutput?: unknown };
  hasParent?: boolean;
  /** Host frame rejects postMessage (blocked / not embedded). */
  throwOnPost?: boolean;
}) {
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
  win.parent = opts.hasParent
    ? {
        postMessage: (msg: unknown) => {
          if (opts.throwOnPost) throw new Error("postMessage blocked");
          posted.push(msg);
        },
      }
    : win;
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
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("posts ui/initialize with required appInfo (exact params)", () => {
    const update = vi.fn();
    const { win, posted } = makeFakeWin({ hasParent: true });

    widgetBootstrap(win, update);

    expect(posted).toHaveLength(1);
    // toEqual — toMatchObject would allow missing appInfo (how the defect shipped).
    expect(posted[0]).toEqual({
      jsonrpc: "2.0",
      id: 1,
      method: "ui/initialize",
      params: {
        protocolVersion: "2026-01-26",
        appInfo: { name: "playaos-widget", version: "1.0.0" },
        appCapabilities: { availableDisplayModes: ["inline"] },
      },
    });
    // No tools capability — widgets are not MCP tool servers for the host.
    expect(JSON.stringify(posted[0])).not.toContain("listChanged");
    expect(JSON.stringify(posted[0])).not.toContain("clientInfo");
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

  it("keeps the last good render when a later tool-result reports isError", () => {
    const update = vi.fn();
    const { win, emit } = makeFakeWin({ hasParent: true });

    widgetBootstrap(win, update);
    emit("message", {
      source: win.parent,
      data: {
        jsonrpc: "2.0",
        method: "ui/notifications/tool-result",
        params: { structuredContent: { events: [1] } },
      },
    });
    update.mockClear();
    emit("message", {
      source: win.parent,
      data: { jsonrpc: "2.0", method: "ui/notifications/tool-result", params: { isError: true } },
    });

    expect(update).not.toHaveBeenCalled();
  });

  it("shows an error when the first tool-result reports isError (no prior frame)", () => {
    const update = vi.fn();
    const { win, emit } = makeFakeWin({ hasParent: true });

    widgetBootstrap(win, update);
    emit("message", {
      source: win.parent,
      data: {
        jsonrpc: "2.0",
        method: "ui/notifications/tool-result",
        params: { isError: true, content: [{ type: "text", text: "boom" }] },
      },
    });

    expect(update).toHaveBeenCalledWith({ kind: "widget_error", message: "boom" });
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

  it("ignores missing or non-object message data", () => {
    const update = vi.fn();
    const { win, emit } = makeFakeWin({ hasParent: true });

    widgetBootstrap(win, update);
    for (const data of [null, undefined, "string", 42]) {
      emit("message", { source: win.parent, data });
    }
    expect(update).not.toHaveBeenCalled();
  });

  it("surfaces a visible failure when ui/initialize returns a JSON-RPC error", () => {
    const update = vi.fn();
    const { win, posted, emit } = makeFakeWin({ hasParent: true });

    widgetBootstrap(win, update);
    expect(posted).toHaveLength(1); // only the initialize request
    emit("message", {
      source: win.parent,
      data: { jsonrpc: "2.0", id: 1, error: { code: -32602, message: "Invalid params" } },
    });
    expect(posted).toHaveLength(1); // no initialized ack
    expect(update).toHaveBeenCalledWith({ kind: "widget_error", message: "Invalid params" });
  });

  it("times out into a visible failure when the host never answers initialize", () => {
    const update = vi.fn();
    const { win } = makeFakeWin({ hasParent: true });

    widgetBootstrap(win, update);
    expect(update).not.toHaveBeenCalled();
    vi.advanceTimersByTime(8_000);
    expect(update).toHaveBeenCalledWith({ kind: "widget_error", message: "Host did not respond" });
  });

  it("acks ui/initialize only once even if the host re-sends the result", () => {
    const update = vi.fn();
    const { win, posted, emit } = makeFakeWin({ hasParent: true });

    widgetBootstrap(win, update);
    const result = { jsonrpc: "2.0", id: 1, result: { protocolVersion: "2026-01-26" } };
    emit("message", { source: win.parent, data: result });
    emit("message", { source: win.parent, data: result });

    expect(posted.filter((m) => (m as { method?: string }).method === "ui/notifications/initialized")).toHaveLength(1);
  });

  it("renders a signal on tool-cancelled when nothing has rendered yet", () => {
    const update = vi.fn();
    const { win, emit } = makeFakeWin({ hasParent: true });

    widgetBootstrap(win, update);
    emit("message", {
      source: win.parent,
      data: {
        jsonrpc: "2.0",
        method: "ui/notifications/tool-cancelled",
        params: { reason: "User cancelled" },
      },
    });

    expect(update).toHaveBeenCalledWith({ kind: "widget_error", message: "User cancelled" });
  });

  it("does not overwrite a cancel message when the init timer later fires", () => {
    const update = vi.fn();
    const { win, emit } = makeFakeWin({ hasParent: true });

    widgetBootstrap(win, update);
    emit("message", {
      source: win.parent,
      data: {
        jsonrpc: "2.0",
        method: "ui/notifications/tool-cancelled",
        params: { reason: "User cancelled" },
      },
    });
    update.mockClear();
    vi.advanceTimersByTime(8_000);
    expect(update).not.toHaveBeenCalled();
  });

  it("ignores a late initialize success after the init timeout", () => {
    const update = vi.fn();
    const { win, posted, emit } = makeFakeWin({ hasParent: true });

    widgetBootstrap(win, update);
    vi.advanceTimersByTime(8_000);
    expect(update).toHaveBeenCalledWith({ kind: "widget_error", message: "Host did not respond" });
    update.mockClear();
    emit("message", {
      source: win.parent,
      data: { jsonrpc: "2.0", id: 1, result: { protocolVersion: "2026-01-26" } },
    });
    expect(update).not.toHaveBeenCalled();
    expect(posted.filter((m) => (m as { method?: string }).method === "ui/notifications/initialized")).toHaveLength(0);
  });

  it("does not overwrite a successful tool-result if init never completes", () => {
    const update = vi.fn();
    const { win, emit } = makeFakeWin({ hasParent: true });

    widgetBootstrap(win, update);
    emit("message", {
      source: win.parent,
      data: {
        jsonrpc: "2.0",
        method: "ui/notifications/tool-result",
        params: { structuredContent: { events: [1] } },
      },
    });
    expect(update).toHaveBeenCalledWith({ events: [1] });
    update.mockClear();
    vi.advanceTimersByTime(8_000);
    expect(update).not.toHaveBeenCalled();
  });

  it("answers ui/resource-teardown with an empty result", () => {
    const update = vi.fn();
    const { win, posted, emit } = makeFakeWin({ hasParent: true });

    widgetBootstrap(win, update);
    emit("message", {
      source: win.parent,
      data: { jsonrpc: "2.0", id: 42, method: "ui/resource-teardown", params: {} },
    });

    expect(posted).toContainEqual({ jsonrpc: "2.0", id: 42, result: {} });
  });

  it("does not fire init timeout or ack init after resource-teardown", () => {
    const update = vi.fn();
    const { win, posted, emit } = makeFakeWin({ hasParent: true });

    widgetBootstrap(win, update);
    emit("message", {
      source: win.parent,
      data: { jsonrpc: "2.0", id: 42, method: "ui/resource-teardown", params: {} },
    });
    update.mockClear();
    vi.advanceTimersByTime(8_000);
    expect(update).not.toHaveBeenCalled();
    emit("message", {
      source: win.parent,
      data: { jsonrpc: "2.0", id: 1, result: { protocolVersion: "2026-01-26" } },
    });
    expect(posted.filter((m) => (m as { method?: string }).method === "ui/notifications/initialized")).toHaveLength(0);
  });

  it("no-ops when window is null", () => {
    expect(() => widgetBootstrap(null, vi.fn())).not.toThrow();
  });

  it("stays idle in a top-level frame (parent === self)", () => {
    const update = vi.fn();
    const { win, posted } = makeFakeWin({ hasParent: false });

    widgetBootstrap(win, update);

    expect(posted).toEqual([]);
    expect(update).not.toHaveBeenCalled();
  });

  it("stays idle when postMessage to the host is blocked", () => {
    const update = vi.fn();
    const { win, posted } = makeFakeWin({ hasParent: true, throwOnPost: true });

    expect(() => widgetBootstrap(win, update)).not.toThrow();
    expect(posted).toEqual([]);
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
 *
 * `portable: true` omits `window.openai` and wires a distinct parent frame so the
 * inlined dual-mode bridge exercises the MCP Apps postMessage path (not only the
 * exported `widgetBootstrap` unit tests).
 */
function runWidgetScript(
  html: string,
  {
    mangleName = false,
    toolOutput = { events: [{ title: "Sunrise Set" }], total: 1 } as unknown,
    portable = false,
  } = {},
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
  const listeners: Record<string, ((e: unknown) => void)[]> = {};
  const posted: unknown[] = [];
  const parent = {
    postMessage: (msg: unknown) => {
      posted.push(msg);
    },
  };
  const win: Record<string, unknown> = {
    addEventListener: (type: string, fn: (e: unknown) => void) => {
      const existing = listeners[type] ?? [];
      existing.push(fn);
      listeners[type] = existing;
    },
  };
  if (portable) {
    win.parent = parent;
  } else {
    win.openai = { toolOutput };
    win.parent = win;
  }

  const sandbox = {
    document: { getElementById: () => root },
    window: win,
    // Bootstrap schedules an initialize timeout; vm sandbox has no browser timers by default.
    setTimeout,
    clearTimeout,
  };
  vm.runInNewContext(source, sandbox);
  return {
    root,
    posted,
    emit: (type: string, e: unknown) => {
      for (const fn of listeners[type] ?? []) fn(e);
    },
    parent,
  };
}

describe("widgetHtml embeds the dual-mode bridge", () => {
  it("inlines the portable ui/initialize handshake in every registered widget", () => {
    for (const w of ALL_WIDGETS) {
      expect(w.html, w.toolName).toContain("ui/initialize");
      expect(w.html, w.toolName).toContain("ui/notifications/tool-result");
    }
  });

  it("actually renders when executed, rather than merely containing the right strings", () => {
    expect(runWidgetScript(eventsWidget.html).root.innerHTML).toContain("Sunrise Set");
  });

  it("executes in every registered widget, including bm camps and packing item", () => {
    // The shell is shared but each widget injects its own renderFn, so a per-widget identifier
    // collision with `bootstrap`/`update`/`esc` would break only that one. An empty payload is
    // enough: the failure this guards against happens at the bootstrap call, before render, and
    // `update` already swallows render errors to keep the last good frame.
    for (const w of ALL_WIDGETS) {
      expect(() => runWidgetScript(w.html, { toolOutput: {}, mangleName: true }), w.toolName).not.toThrow();
    }
  });

  it("still renders when the bundler renames the inlined function", () => {
    // The production failure: the emitted script declared `function e(...)` and called
    // `widgetBootstrap(...)`, so every widget threw "widgetBootstrap is not defined" —
    // green locally, dead in prod. The call site must not depend on that name.
    expect(runWidgetScript(eventsWidget.html, { mangleName: true }).root.innerHTML).toContain("Sunrise Set");
  });

  it("drives the portable postMessage path through the real inlined HTML", () => {
    const { root, posted, emit, parent } = runWidgetScript(eventsWidget.html, { portable: true });
    expect(posted[0]).toMatchObject({ method: "ui/initialize", jsonrpc: "2.0" });
    emit("message", { source: parent, data: { jsonrpc: "2.0", id: 1, result: { protocolVersion: "2026-01-26" } } });
    emit("message", {
      source: parent,
      data: {
        jsonrpc: "2.0",
        method: "ui/notifications/tool-result",
        params: { structuredContent: { events: [{ title: "Portable Sunrise" }], total: 1 } },
      },
    });
    expect(root.innerHTML).toContain("Portable Sunrise");
  });

  it("HTML-escapes payload fields so injected tags never become live markup", () => {
    const xss = "<img src=x onerror=alert(1)>\"'&";
    const { root } = runWidgetScript(eventsWidget.html, {
      toolOutput: { events: [{ title: xss, description: xss }], total: 1 },
    });
    // Escaped entities may appear; raw angle-bracket tags must not.
    expect(root.innerHTML).not.toMatch(/<img\b/i);
    expect(root.innerHTML).toContain("&lt;img");
    expect(root.innerHTML).toContain("&amp;");
  });
});
