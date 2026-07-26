import { describe, expect, it } from "vitest";

import { artWidget, directoryWidget, type WidgetDef, widgetResourceMeta, widgetToolMeta } from "./widgets";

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
  it("emits the portable ui.resourceUri and the OpenAI outputTemplate alias", () => {
    const meta = widgetToolMeta(base) as { ui: { resourceUri: string }; "openai/outputTemplate": string };
    expect(meta.ui.resourceUri).toBe("ui://widget/t.html");
    expect(meta["openai/outputTemplate"]).toBe("ui://widget/t.html");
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
