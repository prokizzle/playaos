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
}

/** Tool `_meta` that binds a tool's result to its widget template. */
export function widgetToolMeta(widget: WidgetDef): Record<string, unknown> {
  return {
    "openai/outputTemplate": widget.templateUri,
    "openai/toolInvocation/invoking": widget.invoking,
    "openai/toolInvocation/invoked": widget.invoked,
    "openai/widgetAccessible": false,
    "openai/resultCanProduceWidget": true,
  };
}

/** Register the widget's HTML as an MCP resource at its template URI. */
export function registerWidgetResource(server: McpServer, widget: WidgetDef): void {
  const meta = { "openai/widgetDescription": widget.description, "openai/widgetPrefersBorder": true };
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
