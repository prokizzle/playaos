/**
 * ChatGPT Apps SDK / MCP Apps widgets for the public gift-layer tools (PLA-848 / M3).
 *
 * A widget = HTML registered at a `ui://widget/*.html` URI, plus tool `_meta` that
 * points the tool's output at that template. The same HTML is registered twice
 * (`registerWidgetResource`): `text/html+skybridge` for ChatGPT and
 * `text/html;profile=mcp-app` for conforming MCP Apps hosts. Dual registration is
 * required because a single MCP resource carries one mimeType — ChatGPT only loads
 * skybridge; the reference MCP Apps host rejects anything except the mcp-app profile.
 *
 * Dogfooded UI today: ChatGPT Developer Mode. Claude connectors call the same tools
 * but do not host these HTML cards (docs/connectors/claude.md). Bootstrap talks to
 * `window.openai` when present, else the portable `ui/initialize` postMessage bridge.
 *
 * Self-contained vanilla JS — no build step. External strings are HTML-escaped
 * (BM data is untrusted). Contract: openai/openai-apps-sdk-examples + SEP-1865.
 */

import type { McpServer } from "@modelcontextprotocol/server";

import { requiredAccountToolMeta } from "./security.js";

/**
 * Origin of the Supabase project — where Storage serves `getPublicUrl` assets
 * (e.g. camp logos). Derived from env so preview/local/alternate projects work;
 * falls back to the prod host when unset.
 */
function supabaseAssetOrigin(): string {
  const raw =
    process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL ?? "https://exampleprojectrefaaa.supabase.co";
  try {
    return new URL(raw).origin;
  } catch {
    return "https://exampleprojectrefaaa.supabase.co";
  }
}

/**
 * ChatGPT (and skybridge-detecting aggregators) key widget rendering off this
 * exact type. It is what `openai/outputTemplate` points at.
 */
export const SKYBRIDGE_MIME = "text/html+skybridge";

/**
 * The MCP Apps mime type (spec 2026-01-26, `apps.mdx:268` — normative MUST), and
 * what `_meta.ui.resourceUri` points at. Hosts do not sniff this leniently: the
 * reference host throws outright on anything else, so a resource served only as
 * `SKYBRIDGE_MIME` is invisible to every conforming host —
 *
 *   // ext-apps examples/basic-host/src/implementation.ts:131
 *   if (content.mimeType !== RESOURCE_MIME_TYPE) {
 *     throw new Error(`Unsupported MIME type: ${content.mimeType}`);
 *   }
 *
 * which is why each widget is registered twice rather than switching types.
 */
export const MCP_APP_MIME = "text/html;profile=mcp-app";

/**
 * Portable twin of a widget's `templateUri`, serving byte-identical HTML under
 * {@link MCP_APP_MIME}. A resource carries exactly one mimeType, so covering both
 * host families means two URIs: `ui://widget/x.html` stays the ChatGPT one and
 * `ui://widget/x.mcp-app.html` is the portable one.
 *
 * Throws rather than returning the URI unchanged: a `templateUri` that does not
 * end in `.html` would otherwise make both registrations target the same URI, so
 * the second would silently overwrite the first and the widget would be served
 * under one mimeType again — the exact bug this function exists to prevent, but
 * now invisible. Every widget is registered at import time, so this surfaces at
 * boot, not on a request.
 */
export function mcpAppTemplateUri(widget: WidgetDef): string {
  const uri = widget.templateUri.replace(/\.html$/, ".mcp-app.html");
  if (uri === widget.templateUri) {
    throw new Error(
      `Widget "${widget.toolName}" templateUri must end in .html to derive its MCP Apps twin: ${widget.templateUri}`,
    );
  }
  return uri;
}

export interface WidgetDef {
  /** The tool this widget renders for (used to name the resource). */
  toolName: string;
  /** `ui://widget/<name>.html` — referenced by the tool's outputTemplate. */
  templateUri: string;
  title: string;
  description: string;
  invoking: string;
  invoked: string;
  html: string;
  /**
   * Hosts the widget loads static assets (images/fonts) from. Declared in the
   * widget CSP so ChatGPT's sandboxed iframe doesn't block them. Omit for
   * widgets that render no external assets.
   */
  resourceDomains?: string[];
}

export interface WidgetToolMetaOptions {
  /**
   * When true, ChatGPT may let the iframe call `window.openai.callTool` (interactive
   * single-item cards). Default false — display-only list/preview widgets.
   */
  interactive?: boolean;
}

/**
 * Tool `_meta` that binds a tool's result to its widget template. Emits both the
 * portable MCP Apps surface (`_meta.ui.resourceUri`) and the OpenAI Apps SDK
 * keys (`openai/outputTemplate`, …) as a compatibility alias — ChatGPT reads the
 * `openai/*` keys today; other MCP Apps hosts read `_meta.ui`.
 */
export function widgetToolMeta(widget: WidgetDef, opts: WidgetToolMetaOptions = {}): Record<string, unknown> {
  return requiredAccountToolMeta({
    // Each surface points at the resource carrying the mimeType it accepts.
    ui: { resourceUri: mcpAppTemplateUri(widget) },
    "openai/outputTemplate": widget.templateUri,
    "openai/toolInvocation/invoking": widget.invoking,
    "openai/toolInvocation/invoked": widget.invoked,
    "openai/widgetAccessible": opts.interactive === true,
    "openai/resultCanProduceWidget": true,
  });
}

/**
 * Resource `_meta` for a widget: description/border hints plus, when the widget
 * loads external assets, CSP `resourceDomains`. Emitted on both the portable
 * surface (`_meta.ui.csp.resourceDomains`, camelCase) and the legacy ChatGPT key
 * (`_meta["openai/widgetCSP"].resource_domains`, snake_case).
 */
export function widgetResourceMeta(widget: WidgetDef): Record<string, unknown> {
  // `prefersBorder` is the portable twin of `openai/widgetPrefersBorder`, so
  // `ui` is always present — it used to appear only alongside CSP, which left
  // the four widgets with no external assets emitting no portable hints at all.
  const ui: Record<string, unknown> = { prefersBorder: true };
  const meta: Record<string, unknown> = {
    ui,
    "openai/widgetDescription": widget.description,
    "openai/widgetPrefersBorder": true,
  };
  if (widget.resourceDomains && widget.resourceDomains.length > 0) {
    ui.csp = { resourceDomains: widget.resourceDomains };
    meta["openai/widgetCSP"] = { resource_domains: widget.resourceDomains };
  }
  return meta;
}

/**
 * Register the widget's HTML twice — once per host family — because a resource
 * carries exactly one mimeType and the two families disagree on which one means
 * "this is a widget".
 *
 *   - `widget.templateUri` @ {@link SKYBRIDGE_MIME} — what ChatGPT reads, via
 *     `openai/outputTemplate`. Byte-for-byte what shipped before; nothing ChatGPT
 *     consumes changes.
 *   - {@link mcpAppTemplateUri} @ {@link MCP_APP_MIME} — what conforming MCP Apps
 *     hosts read, via `_meta.ui.resourceUri`.
 *
 * Registering the second one is purely additive, which is the point: it is safe
 * whether or not ChatGPT ever starts reading `_meta.ui.resourceUri`, since the
 * resource it uses today is untouched (PLA-1028).
 */
export function registerWidgetResource(server: McpServer, widget: WidgetDef): void {
  const meta = widgetResourceMeta(widget);
  const register = (name: string, uri: string, mimeType: string) => {
    server.registerResource(
      name,
      uri,
      { title: widget.title, description: widget.description, mimeType, _meta: meta },
      // `uri.href` rather than the captured `uri` so each resource reports itself.
      async (readUri) => ({
        contents: [{ uri: readUri.href, mimeType, text: widget.html, _meta: meta }],
      }),
    );
  };
  register(`${widget.toolName}-widget`, widget.templateUri, SKYBRIDGE_MIME);
  register(`${widget.toolName}-widget-mcp-app`, mcpAppTemplateUri(widget), MCP_APP_MIME);
}

/** ChatGPT `openai:set_globals` CustomEvent — `detail.globals` is a partial diff. */
interface WidgetSetGlobalsEvent {
  detail?: { globals?: { toolOutput?: unknown } };
}

/** A JSON-RPC 2.0 message from the portable MCP Apps host (SEP-1865). */
interface WidgetHostMessage {
  jsonrpc?: string;
  id?: number | string;
  result?: unknown;
  error?: { code?: number; message?: string };
  method?: string;
  params?: {
    isError?: boolean;
    structuredContent?: unknown;
    /** Host cancel reason for `ui/notifications/tool-cancelled`. */
    reason?: string;
    content?: Array<{ type?: string; text?: string }>;
  };
}

/** Bridge failure envelope — `widgetHtml`'s `update` renders this as visible error text. */
export interface WidgetBridgeError {
  kind: "widget_error";
  message: string;
}

/** `message` MessageEvent from the host frame (only `source`/`data` are read). */
interface WidgetMessageEvent {
  source?: unknown;
  data?: WidgetHostMessage;
}

/**
 * The subset of the iframe `window` the bootstrap touches. Narrowed (not the DOM
 * lib `Window`) so the bootstrap stays trivially fake-able in the node test
 * env, and so `.toString()` embedding carries no lib-DOM type coupling.
 */
interface WidgetWindow {
  openai?: {
    toolOutput?: unknown;
    /** ChatGPT Apps SDK — host-mediated MCP tool call from an accessible widget. */
    callTool?: (name: string, args: Record<string, unknown>) => Promise<unknown> | unknown;
  };
  parent?: WidgetWindow;
  addEventListener(type: "message", fn: (e: WidgetMessageEvent) => void): void;
  addEventListener(type: "openai:set_globals", fn: (e: WidgetSetGlobalsEvent) => void): void;
  postMessage(message: unknown, targetOrigin: string): void;
}

/**
 * Call an MCP tool from an interactive widget via the ChatGPT Apps host.
 * Self-contained for `.toString()` embedding. Rejects when the host does not
 * expose `callTool` (non-interactive / non-ChatGPT surfaces).
 * Accepts a partial window so unit tests need not fake addEventListener/postMessage.
 */
export function callHostTool(
  win: { openai?: WidgetWindow["openai"] } | null,
  name: string,
  args: Record<string, unknown>,
): Promise<unknown> {
  if (!win?.openai?.callTool) {
    return Promise.reject(new Error("Interactive actions require a ChatGPT Apps host"));
  }
  return Promise.resolve(win.openai.callTool(name, args));
}

/**
 * Dual-mode widget bootstrap (PLA-965 / PLA-1029). Wires the widget's
 * `update(data)` to whichever host transport is live, then leaves it event-driven:
 *
 *   - **ChatGPT (OpenAI Apps SDK).** When `win.openai` is present it is
 *     authoritative: read `toolOutput` synchronously, then re-render on each
 *     `openai:set_globals` diff that carries a new `toolOutput`.
 *   - **Portable MCP Apps (SEP-1865 / ext-apps, protocolVersion 2026-01-26).**
 *     When `win.openai` is absent but the frame is embedded, speak JSON-RPC 2.0
 *     over `postMessage`. Register the `message` listener FIRST, post
 *     `ui/initialize` with **`appInfo`** (typed schema; not `clientInfo`), ack
 *     with `ui/notifications/initialized`, render `structuredContent` from
 *     `ui/notifications/tool-result`, surface cancel/error/timeout as
 *     `{ kind: "widget_error", message }`, and reply to `ui/resource-teardown`
 *     with an empty result (read-only widgets have nothing to flush).
 *
 * `appCapabilities.tools` is intentionally omitted — widgets do not expose tools
 * the host can call (`openai/widgetAccessible` stays false for list widgets).
 *
 * Self-contained for `.toString()` embedding (no module-scope closure other than
 * the timeout constant, which is inlined as a number by the compiler).
 */
export function widgetBootstrap(win: WidgetWindow | null, update: (data: unknown) => void): void {
  if (!win) return;
  if (win.openai) {
    // ChatGPT host: authoritative. Render toolOutput now + on every diff.
    update(win.openai.toolOutput);
    win.addEventListener("openai:set_globals", (e: WidgetSetGlobalsEvent) => {
      if (e?.detail?.globals && e.detail.globals.toolOutput !== undefined) update(e.detail.globals.toolOutput);
    });
    return;
  }
  const host = win.parent;
  if (!host || host === win) return;
  // Portable MCP Apps (SEP-1865) host. JSON-RPC 2.0 over postMessage.
  const INIT_ID = 1;
  const INIT_TIMEOUT_MS = 8000;
  let initialized = false;
  let hasRendered = false;
  let initTimedOut = false;

  const fail = (message: string) => {
    // Shape: WidgetBridgeError — keep plain object so .toString() inlining stays valid JS.
    update({ kind: "widget_error", message });
  };

  const initTimer = setTimeout(() => {
    // hasRendered: tool-result can arrive before init completes; never wipe a good frame.
    if (initialized || initTimedOut || hasRendered) return;
    initTimedOut = true;
    fail("Host did not respond");
  }, INIT_TIMEOUT_MS);

  win.addEventListener("message", (e: WidgetMessageEvent) => {
    if (e.source !== host) return; // only trust the host frame
    const m = e.data;
    if (m?.jsonrpc !== "2.0") return;

    // ui/initialize response (success or error). Ignore after timeout so a late
    // success cannot flip the UI off the "Host did not respond" error (PLA-1029).
    if (m.id === INIT_ID && !initialized && !initTimedOut) {
      if (m.error) {
        clearTimeout(initTimer);
        initialized = true;
        fail(m.error.message || "Host initialize failed");
        return;
      }
      if (m.result) {
        clearTimeout(initTimer);
        initialized = true;
        try {
          host.postMessage({ jsonrpc: "2.0", method: "ui/notifications/initialized", params: {} }, "*");
        } catch {
          // Host rejects the ack but may still push tool-result.
        }
        return;
      }
    }

    // Host teardown request — answer so the host does not hang on its timeout.
    // Read-only widgets have no local state to flush (PLA-1029). Settle init so
    // the 8s timer and a late ui/initialize result cannot fire after teardown.
    if (m.method === "ui/resource-teardown" && m.id != null) {
      clearTimeout(initTimer);
      if (!initialized) initialized = true;
      try {
        host.postMessage({ jsonrpc: "2.0", id: m.id, result: {} }, "*");
      } catch {
        /* ignore */
      }
      return;
    }

    if (m.method === "ui/notifications/tool-cancelled") {
      // Stop the init timer so a later "Host did not respond" cannot overwrite cancel.
      clearTimeout(initTimer);
      if (!initialized) initialized = true;
      const reason = m.params?.reason || "Cancelled";
      if (!hasRendered) fail(String(reason));
      return;
    }

    if (m.method === "ui/notifications/tool-result" && m.params) {
      if (m.params.isError) {
        // Keep last good frame when we have one; first-call isError would leave
        // the loading placeholder forever otherwise (PLA-1029).
        if (!hasRendered) {
          clearTimeout(initTimer);
          if (!initialized) initialized = true;
          const text = m.params.content?.find((c) => c?.type === "text" && c.text)?.text;
          fail(text || "Tool failed");
        }
        return;
      }
      clearTimeout(initTimer);
      if (!initialized) initialized = true;
      hasRendered = true;
      update(m.params.structuredContent);
    }
  });

  try {
    host.postMessage(
      {
        jsonrpc: "2.0",
        id: INIT_ID,
        method: "ui/initialize",
        params: {
          protocolVersion: "2026-01-26",
          // Typed ext-apps schema requires appInfo (not clientInfo / capabilities).
          appInfo: { name: "playaos-widget", version: "1.0.0" },
          appCapabilities: { availableDisplayModes: ["inline"] },
        },
      },
      "*",
    );
  } catch {
    clearTimeout(initTimer);
    // Not embedded / postMessage blocked: nothing to render, stay idle.
  }
}

// Shared widget chrome: reads the tool result via whichever host transport is
// live (ChatGPT `window.openai` or the portable MCP Apps postMessage bridge),
// re-renders on update, and provides an HTML-escape helper. The widget-specific
// `render(data)` is injected as `renderFn`, and the `widgetBootstrap` above is
// inlined via `.toString()` so the HTML needs no build step.
//
// The inlined function is BOUND TO A LOCAL `var`, never called by its own name.
// `.toString()` reproduces whatever identifier the bundler left behind, and every
// consumer re-bundles this package — `services/api` runs a Next production build,
// which minifies `widgetBootstrap` down to something like `e`. The emitted HTML
// then declared `function e(...)` while calling `widgetBootstrap(...)`, so every
// widget died with "widgetBootstrap is not defined" in production while passing
// locally, where nothing is minified. Binding the result keeps the call site
// independent of a name we do not control.
function widgetHtml(title: string, body: string, renderFn: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${title}</title>
<meta name="viewport" content="width=device-width, initial-scale=1" />
<style>
  :root { color-scheme: light dark; }
  body { font: 14px/1.45 system-ui, sans-serif; margin: 0; padding: 12px; }
  .empty { color: #888; padding: 16px 4px; }
  .item { padding: 10px 0; border-bottom: 1px solid color-mix(in srgb, currentColor 12%, transparent); }
  .item:last-child { border-bottom: 0; }
  .title { font-weight: 600; }
  .meta { color: #888; font-size: 12px; margin-top: 2px; }
  .desc { margin-top: 4px; }
  .badge { display: inline-block; font-size: 11px; padding: 1px 6px; border-radius: 999px; background: color-mix(in srgb, currentColor 12%, transparent); margin-left: 6px; }
  .count { color: #888; font-size: 12px; margin-bottom: 8px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 10px; }
  .card { padding-bottom: 8px; }
  .thumb { width: 100%; height: 110px; object-fit: cover; border-radius: 8px; display: block; margin-bottom: 4px; }
  .logo { width: 18px; height: 18px; border-radius: 4px; vertical-align: middle; margin-right: 6px; object-fit: cover; }
  .list { margin: 4px 0 0; padding-left: 18px; }
  .list li { margin: 2px 0; }
  .actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
  .actions button {
    font: inherit; font-size: 13px; padding: 6px 10px; border-radius: 8px;
    border: 1px solid color-mix(in srgb, currentColor 25%, transparent);
    background: color-mix(in srgb, currentColor 6%, transparent); cursor: pointer;
  }
  .actions button.active { font-weight: 700; border-color: color-mix(in srgb, currentColor 55%, transparent); }
  .actions button:disabled { opacity: 0.5; cursor: default; }
  .err { color: #c44; font-size: 12px; margin-top: 8px; }
  .ok { color: #2a7; font-size: 12px; margin-top: 8px; }
</style>
</head>
<body>
<main id="root">${body}</main>
<script>
  function esc(s){return String(s==null?"":s).replace(/[&<>"']/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c];});}
  var callHostTool = ${callHostTool.toString()};
  ${renderFn}
  function update(data){
    if (data == null) return;
    // Portable bridge failures (init error/timeout, cancel, first-call isError).
    if (data.kind === "widget_error") {
      var root = document.getElementById("root");
      if (root) root.innerHTML = '<div class="empty err">' + esc(data.message || "Something went wrong") + '</div>';
      return;
    }
    try { render(data); } catch (e) { /* keep last good render */ }
  }
  var bootstrap = ${widgetBootstrap.toString()};
  bootstrap(typeof window !== "undefined" ? window : null, update);
</script>
</body>
</html>`;
}

const eventsRender = `
function render(data){
  var events = (data && data.events) || [];
  var total = data && typeof data.total === "number" ? data.total : events.length;
  var root = document.getElementById("root");
  // An empty list means either "not published yet" or "our sync broke"; the tool
  // sends a note that says which. Rendering a bare "No events found." here would
  // throw that distinction away, which is the bug this widget existed to show.
  if (!events.length){
    root.innerHTML = '<div class="empty">' + esc((data && data.note) || "No events found.") + '</div>';
    return;
  }
  var head = '<div class="count">Showing ' + events.length + ' of ' + total + ' events</div>';
  root.innerHTML = head + events.map(function(e){
    var type = e.eventType && e.eventType.label ? '<span class="badge">' + esc(e.eventType.label) + '</span>' : '';
    // hostedByCampName is the joined bm_camps.name. The old field was the raw
    // hosted_by_camp uid, which rendered as an opaque identifier (PLA-992).
    var camp = e.hostedByCampName ? '<div class="meta">Hosted by ' + esc(e.hostedByCampName) + '</div>' : '';
    var at = e.locatedAtArtName ? '<div class="meta">At: ' + esc(e.locatedAtArtName) + '</div>'
           : (e.otherLocation ? '<div class="meta">At: ' + esc(e.otherLocation) + '</div>' : '');
    var desc = e.description ? '<div class="desc">' + esc(e.description) + '</div>' : '';
    return '<div class="item"><div class="title">' + esc(e.title) + type + '</div>' + camp + at + desc + '</div>';
  }).join("");
}`;

export const eventsWidget: WidgetDef = {
  toolName: "playaos_list_events",
  templateUri: "ui://widget/playa-events.html",
  title: "Burning Man events",
  description: "A scrollable list of Burning Man playa events.",
  invoking: "Finding events…",
  invoked: "Events loaded",
  html: widgetHtml("Burning Man events", '<div class="empty">Loading events…</div>', eventsRender),
};

const artRender = `
function render(data){
  var art = (data && data.art) || [];
  var total = data && typeof data.total === "number" ? data.total : art.length;
  var root = document.getElementById("root");
  if (!art.length){
    root.innerHTML = '<div class="empty">' + esc((data && data.note) || "No art found.") + '</div>';
    return;
  }
  var head = '<div class="count">Showing ' + art.length + ' of ' + total + ' installations</div>';
  root.innerHTML = head + '<div class="grid">' + art.map(function(a){
    var thumb = a.images && a.images[0] && a.images[0].thumbnail_url
      ? '<img class="thumb" loading="lazy" decoding="async" src="' + esc(a.images[0].thumbnail_url) + '" alt="' + esc(a.name) + '" />' : '';
    var by = a.artist ? '<div class="meta">' + esc(a.artist) + (a.hometown ? ' · ' + esc(a.hometown) : '') + '</div>' : '';
    var loc = a.locationString ? '<div class="meta">' + esc(a.locationString) + '</div>' : '';
    return '<div class="card">' + thumb + '<div class="title">' + esc(a.name) + '</div>' + by + loc + '</div>';
  }).join("") + '</div>';
}`;

export const artWidget: WidgetDef = {
  toolName: "playaos_list_art",
  templateUri: "ui://widget/playa-art.html",
  title: "Burning Man art",
  description: "A gallery of Burning Man art installations.",
  invoking: "Finding art…",
  invoked: "Art loaded",
  html: widgetHtml("Burning Man art", '<div class="empty">Loading art…</div>', artRender),
  // Burning Man serves art imagery from its Widen DAM. Sampled from the ingested
  // `bm_art` rows rather than a live API call: all 323 art images for 2026 carry
  // an `https://burningman.widen.net/...` thumbnail, with no second host.
  // Single literal, no wildcard — a new host must be added deliberately.
  resourceDomains: ["https://burningman.widen.net"],
};

const directoryRender = `
function render(data){
  var camps = (data && data.camps) || [];
  var total = data && typeof data.total === "number" ? data.total : camps.length;
  var root = document.getElementById("root");
  if (!camps.length){ root.innerHTML = '<div class="empty">No camps found.</div>'; return; }
  var head = '<div class="count">Showing ' + camps.length + ' of ' + total + ' camps</div>';
  root.innerHTML = head + camps.map(function(c){
    var logo = c.logoUrl ? '<img class="logo" loading="lazy" decoding="async" src="' + esc(c.logoUrl) + '" alt="' + esc(c.name) + ' logo" />' : '';
    var comm = c.community && c.community.name ? '<span class="badge">' + esc(c.community.name) + '</span>' : '';
    var tag = c.tagline ? '<div class="meta">' + esc(c.tagline) + '</div>' : '';
    var desc = c.description ? '<div class="desc">' + esc(c.description) + '</div>' : '';
    return '<div class="item"><div class="title">' + logo + esc(c.name) + comm + '</div>' + tag + desc + '</div>';
  }).join("");
}`;

const bmCampsRender = `
function render(data){
  var camps = (data && data.camps) || [];
  var total = data && typeof data.total === "number" ? data.total : camps.length;
  var root = document.getElementById("root");
  if (!camps.length){
    root.innerHTML = '<div class="empty">' + esc((data && data.note) || "No camps found.") + '</div>';
    return;
  }
  var head = '<div class="count">Showing ' + camps.length + ' of ' + total + ' registered camps</div>';
  root.innerHTML = head + camps.map(function(c){
    var where = c.locationString ? '<div class="meta">' + esc(c.locationString) + '</div>' : '';
    var from = c.hometown ? '<div class="meta">From ' + esc(c.hometown) + '</div>' : '';
    var open = c.acceptingCampers ? '<span class="badge">accepting campers</span>' : '';
    var desc = c.description ? '<div class="desc">' + esc(c.description) + '</div>' : '';
    return '<div class="item"><div class="title">' + esc(c.name) + open + '</div>' + where + from + desc + '</div>';
  }).join("");
}`;

export const bmCampsWidget: WidgetDef = {
  toolName: "playaos_list_bm_camps",
  templateUri: "ui://widget/bm-camps.html",
  title: "Registered Burning Man camps",
  description: "Theme camps registered with Black Rock City — not the PlayaOS camp directory.",
  invoking: "Searching the BRC registry…",
  invoked: "Camps loaded",
  html: widgetHtml("Registered Burning Man camps", '<div class="empty">Loading camps…</div>', bmCampsRender),
};

export const directoryWidget: WidgetDef = {
  toolName: "playaos_list_camp_directory",
  templateUri: "ui://widget/playa-directory.html",
  title: "Public camp directory",
  description: "Cards for camps with a public PlayaOS profile.",
  invoking: "Finding camps…",
  invoked: "Camps loaded",
  html: widgetHtml("Public camp directory", '<div class="empty">Loading camps…</div>', directoryRender),
  // Camp logos come from either Supabase Storage (`getPublicUrl` → project host)
  // or Vercel Blob — the two hosts allowed for org images (see
  // `src/lib/branding/site-images.ts` ALLOWED_IMAGE_SUFFIXES).
  resourceDomains: [supabaseAssetOrigin(), "https://*.public.blob.vercel-storage.com"],
};

const packingRender = `
function render(data){
  var cats = (data && data.categories) || [];
  var root = document.getElementById("root");
  if (!cats.length){ root.innerHTML = '<div class="empty">Packing list unavailable.</div>'; return; }
  root.innerHTML = cats.map(function(cat){
    var items = (cat.items || []).map(function(it){
      var notes = it.notes ? ' <span class="meta">' + esc(it.notes) + '</span>' : '';
      return '<li>' + esc(it.name) + notes + '</li>';
    }).join("");
    return '<div class="item"><div class="title">' + esc(cat.name) + '</div><ul class="list">' + items + '</ul></div>';
  }).join("");
}`;

export const packingWidget: WidgetDef = {
  toolName: "playaos_get_packing_template",
  templateUri: "ui://widget/playa-packing.html",
  title: "Burning Man packing list",
  description: "The canonical Burning Man packing list, grouped by category.",
  invoking: "Loading packing list…",
  invoked: "Packing list loaded",
  html: widgetHtml("Burning Man packing list", '<div class="empty">Loading packing list…</div>', packingRender),
};

/** Single packing-list item card — status / hide actions via callTool (interactive). */
const packingItemRender = `
var _packingItem = null;
var _packingBusy = false;
var _packingMsg = "";
var _packingErr = "";
function packingStatusLabel(s){
  if (!s) return "unset";
  if (s === "camp_has") return "camp has";
  if (s === "nope") return "not bringing";
  return String(s);
}
function render(data){
  if (data && data.kind === "packing_item") {
    _packingItem = data;
    _packingMsg = "";
    _packingErr = "";
  }
  var it = _packingItem;
  var root = document.getElementById("root");
  if (!it){ root.innerHTML = '<div class="empty">No packing item.</div>'; return; }
  var notes = it.notes ? '<div class="desc">' + esc(it.notes) + '</div>' : '';
  var badge = '<span class="badge">' + esc(packingStatusLabel(it.status)) + '</span>';
  var hidden = it.hidden ? '<div class="meta">Hidden from your list</div>' : '';
  var actions = (it.actions || []);
  var btns = "";
  if (actions.length) {
    btns = '<div class="actions" role="group" aria-label="Packing status">';
    ["have","need","nope","packed","camp_has"].forEach(function(st){
      if (actions.indexOf(st) < 0) return;
      var active = it.status === st ? " active" : "";
      btns += '<button type="button" data-action="status" data-status="' + st + '" class="' + active + '"'
        + (_packingBusy ? " disabled" : "") + ">" + esc(packingStatusLabel(st)) + "</button>";
    });
    if (actions.indexOf("hide") >= 0) {
      btns += '<button type="button" data-action="hide"' + (_packingBusy ? " disabled" : "") + ">Hide</button>";
    }
    btns += "</div>";
  }
  var foot = _packingErr ? '<div class="err">' + esc(_packingErr) + '</div>'
           : (_packingMsg ? '<div class="ok">' + esc(_packingMsg) + '</div>' : "");
  root.innerHTML =
    '<div class="item">'
    + '<div class="title">' + esc(it.name) + badge + '</div>'
    + '<div class="meta">' + esc(it.category) + (it.year != null ? ' · ' + esc(it.year) : '') + '</div>'
    + notes + hidden + btns + foot
    + '</div>';
  root.onclick = function(ev){
    var t = ev.target;
    if (!t || !t.getAttribute) return;
    var action = t.getAttribute("data-action");
    if (!action || _packingBusy || !_packingItem) return;
    _packingBusy = true;
    _packingErr = "";
    _packingMsg = "";
    render(_packingItem);
    var win = typeof window !== "undefined" ? window : null;
    var p;
    if (action === "status") {
      var st = t.getAttribute("data-status");
      p = callHostTool(win, "playaos_set_packing_item_status", {
        slug: _packingItem.slug,
        status: st,
        year: _packingItem.year
      });
    } else if (action === "hide") {
      p = callHostTool(win, "playaos_hide_packing_item", { slug: _packingItem.slug });
    } else {
      _packingBusy = false;
      return;
    }
    Promise.resolve(p).then(function(res){
      _packingBusy = false;
      // Prefer host-pushed toolOutput (set_globals); fall back to response body.
      var next = res && res.structuredContent ? res.structuredContent
               : (res && res.kind === "packing_item" ? res : null);
      if (next && next.kind === "packing_item") {
        _packingItem = next;
        _packingMsg = next.hidden ? "Hidden" : "Updated";
      } else if (action === "status") {
        _packingItem = Object.assign({}, _packingItem, { status: t.getAttribute("data-status") });
        _packingMsg = "Updated";
      } else if (action === "hide") {
        _packingItem = Object.assign({}, _packingItem, { hidden: true, actions: [] });
        _packingMsg = "Hidden";
      }
      render(_packingItem);
    }).catch(function(err){
      _packingBusy = false;
      _packingErr = (err && err.message) ? err.message : "Action failed";
      render(_packingItem);
    });
  };
}`;

export const packingItemWidget: WidgetDef = {
  toolName: "playaos_show_packing_item",
  templateUri: "ui://widget/playa-packing-item.html",
  title: "Packing list item",
  description: "One packing-list item with have/need/nope/packed/camp_has and hide actions.",
  invoking: "Loading packing item…",
  invoked: "Packing item ready",
  html: widgetHtml("Packing list item", '<div class="empty">Loading packing item…</div>', packingItemRender),
};

const listingsRender = `
function render(data){
  var items = (data && data.listings) || [];
  var root = document.getElementById("root");
  if (!items.length){ root.innerHTML = '<div class="empty">No listings found.</div>'; return; }
  var head = '<div class="count">' + items.length + ' listings</div>';
  root.innerHTML = head + items.map(function(it){
    var price = (it.price != null) ? '<span class="badge">$' + esc(it.price) + '</span>' : '';
    var cat = it.category ? '<span class="badge">' + esc(String(it.category).replace(/_/g, ' ')) + '</span>' : '';
    var loc = it.location ? '<div class="meta">' + esc(it.location) + '</div>' : '';
    var body = it.body ? '<div class="desc">' + esc(it.body) + '</div>' : '';
    return '<div class="item"><div class="title">' + esc(it.title) + price + cat + '</div>' + loc + body + '</div>';
  }).join("");
}`;

export const listingsWidget: WidgetDef = {
  toolName: "playaos_search_listings",
  templateUri: "ui://widget/playa-listings.html",
  title: "Marketplace listings",
  description: "Public PlayaOS marketplace listings (Burning Man classifieds).",
  invoking: "Searching listings…",
  invoked: "Listings loaded",
  html: widgetHtml("Marketplace listings", '<div class="empty">Loading listings…</div>', listingsRender),
};

/**
 * Every widget the public server registers, in registration order.
 *
 * Single source of truth so a new widget cannot be added without picking up the
 * per-widget test loops: `bmCampsWidget` shipped in `e19a427c` and was silently
 * absent from both of them, which mattered because one of those loops exists to
 * catch the minification bug that killed every widget in production (`d33eafe4`).
 */
export const ALL_WIDGETS: readonly WidgetDef[] = [
  eventsWidget,
  artWidget,
  packingWidget,
  packingItemWidget,
  directoryWidget,
  listingsWidget,
  bmCampsWidget,
];
