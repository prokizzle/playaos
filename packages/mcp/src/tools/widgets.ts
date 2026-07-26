/**
 * ChatGPT Apps SDK widgets for the public gift-layer tools (PLA-848 / M3).
 *
 * A widget = an HTML resource (mimeType `text/html+skybridge`) registered at a
 * `ui://widget/*.html` URI, plus tool `_meta` that points the tool's output at
 * that template. ChatGPT renders the HTML in an iframe and exposes the tool's
 * `structuredContent` to it as `window.openai.toolOutput`. The widget HTML here
 * is self-contained vanilla JS — no build step — and re-renders on the
 * `openai:set_globals` event. All external strings are HTML-escaped (BM data is
 * untrusted). Contract reference: openai/openai-apps-sdk-examples.
 */

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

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

/**
 * Tool `_meta` that binds a tool's result to its widget template. Emits both the
 * portable MCP Apps surface (`_meta.ui.resourceUri`) and the OpenAI Apps SDK
 * keys (`openai/outputTemplate`, …) as a compatibility alias — ChatGPT reads the
 * `openai/*` keys today; other MCP Apps hosts read `_meta.ui`.
 */
export function widgetToolMeta(widget: WidgetDef): Record<string, unknown> {
  return {
    ui: { resourceUri: widget.templateUri },
    "openai/outputTemplate": widget.templateUri,
    "openai/toolInvocation/invoking": widget.invoking,
    "openai/toolInvocation/invoked": widget.invoked,
    "openai/widgetAccessible": false,
    "openai/resultCanProduceWidget": true,
  };
}

/**
 * Resource `_meta` for a widget: description/border hints plus, when the widget
 * loads external assets, CSP `resourceDomains`. Emitted on both the portable
 * surface (`_meta.ui.csp.resourceDomains`, camelCase) and the legacy ChatGPT key
 * (`_meta["openai/widgetCSP"].resource_domains`, snake_case).
 */
export function widgetResourceMeta(widget: WidgetDef): Record<string, unknown> {
  const meta: Record<string, unknown> = {
    "openai/widgetDescription": widget.description,
    "openai/widgetPrefersBorder": true,
  };
  if (widget.resourceDomains && widget.resourceDomains.length > 0) {
    meta.ui = { csp: { resourceDomains: widget.resourceDomains } };
    meta["openai/widgetCSP"] = { resource_domains: widget.resourceDomains };
  }
  return meta;
}

/**
 * Register the widget's HTML as an MCP resource at its template URI.
 *
 * mimeType stays `text/html+skybridge`: ChatGPT (and skybridge-detecting
 * aggregators) key widget rendering off that exact type. The portable MCP Apps
 * `text/html;profile=mcp-app` is intentionally NOT the primary type here — a
 * resource carries a single mimeType, and switching it would break the live
 * ChatGPT render for no current benefit (no MCP Apps host consumes us yet).
 */
export function registerWidgetResource(server: McpServer, widget: WidgetDef): void {
  const meta = widgetResourceMeta(widget);
  server.registerResource(
    `${widget.toolName}-widget`,
    widget.templateUri,
    { title: widget.title, description: widget.description, mimeType: "text/html+skybridge", _meta: meta },
    async (uri) => ({
      contents: [{ uri: uri.href, mimeType: "text/html+skybridge", text: widget.html, _meta: meta }],
    }),
  );
}

// Shared widget chrome: reads window.openai.toolOutput, re-renders on update,
// and provides an HTML-escape helper. The widget-specific `render(data)` is
// injected as `renderFn`.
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
</style>
</head>
<body>
<main id="root">${body}</main>
<script>
  function esc(s){return String(s==null?"":s).replace(/[&<>"']/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c];});}
  ${renderFn}
  function update(data){ if (data == null) return; try { render(data); } catch (e) { /* keep last good render */ } }
  if (typeof window !== "undefined") {
    update(window.openai && window.openai.toolOutput);
    window.addEventListener("openai:set_globals", function(e){
      if (e && e.detail && e.detail.globals && e.detail.globals.toolOutput !== undefined) update(e.detail.globals.toolOutput);
    });
  }
</script>
</body>
</html>`;
}

const eventsRender = `
function render(data){
  var events = (data && data.events) || [];
  var total = data && typeof data.total === "number" ? data.total : events.length;
  var root = document.getElementById("root");
  if (!events.length){ root.innerHTML = '<div class="empty">No events found.</div>'; return; }
  var head = '<div class="count">Showing ' + events.length + ' of ' + total + ' events</div>';
  root.innerHTML = head + events.map(function(e){
    var type = e.event_type && e.event_type.label ? '<span class="badge">' + esc(e.event_type.label) + '</span>' : '';
    var camp = e.hosted_by_camp ? '<div class="meta">Hosted by ' + esc(e.hosted_by_camp) + '</div>' : '';
    var desc = e.description ? '<div class="desc">' + esc(e.description) + '</div>' : '';
    return '<div class="item"><div class="title">' + esc(e.title) + type + '</div>' + camp + desc + '</div>';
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
  if (!art.length){ root.innerHTML = '<div class="empty">No art found.</div>'; return; }
  var head = '<div class="count">Showing ' + art.length + ' of ' + total + ' installations</div>';
  root.innerHTML = head + '<div class="grid">' + art.map(function(a){
    var thumb = a.images && a.images[0] && a.images[0].thumbnail_url
      ? '<img class="thumb" loading="lazy" decoding="async" src="' + esc(a.images[0].thumbnail_url) + '" alt="' + esc(a.name) + '" />' : '';
    var by = a.artist ? '<div class="meta">' + esc(a.artist) + (a.hometown ? ' · ' + esc(a.hometown) : '') + '</div>' : '';
    var loc = a.location_string ? '<div class="meta">' + esc(a.location_string) + '</div>' : '';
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
  // TODO(PLA-965): art thumbnails come straight from the Burning Man API
  // (`api.burningman.org`); their image host can only be confirmed from an
  // authenticated, in-season response. Declare the real `resourceDomains` once
  // sampled — until then art thumbnails may be CSP-blocked in the widget.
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
