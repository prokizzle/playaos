import { describe, expect, it, vi } from "vitest";

// Mock the sanity email-content module to avoid @sanity/client initialization (requires projectId)
vi.mock("@/lib/sanity/email-content", () => ({
  interpolateVariables: (template: string, vars: Record<string, string | number>) =>
    template.replace(/\{\{(\w+)\}\}/g, (match, key: string) => (key in vars ? String(vars[key]) : match)),
}));

import { renderCmsBody } from "./render-cms-body";

// Helper: render to static HTML string for assertion
function renderToHtml(body: string, vars: Record<string, string | number> = {}): string {
  const node = renderCmsBody(body, vars);
  // renderCmsBody returns a React element — serialize to check sanitized HTML
  // We extract the __html from the dangerouslySetInnerHTML prop
  const element = node as React.ReactElement;
  const div = element.props.children as React.ReactElement;
  return div.props.dangerouslySetInnerHTML.__html as string;
}

describe("renderCmsBody", () => {
  // ---------------------------------------------------------------------------
  // Sanitization
  // ---------------------------------------------------------------------------

  it("strips <script> tags", () => {
    const html = renderToHtml('<p>Hello</p><script>alert("xss")</script>');
    expect(html).not.toContain("<script");
    expect(html).toContain("<p>Hello</p>");
  });

  it("strips <img> tags", () => {
    const html = renderToHtml('<p>Hi</p><img src="x" onerror="alert(1)">');
    expect(html).not.toContain("<img");
    expect(html).toContain("<p>Hi</p>");
  });

  it("strips event handler attributes", () => {
    const html = renderToHtml('<p onclick="alert(1)">Click</p>');
    expect(html).not.toContain("onclick");
    expect(html).toContain("<p>Click</p>");
  });

  it("strips onerror attributes from elements", () => {
    const html = renderToHtml('<a href="x" onerror="alert(1)">Link</a>');
    expect(html).not.toContain("onerror");
  });

  it("allows safe tags to pass through", () => {
    const html = renderToHtml("<p><strong>Bold</strong> and <em>italic</em></p>");
    expect(html).toContain("<strong>Bold</strong>");
    expect(html).toContain("<em>italic</em>");
    expect(html).toContain("<p>");
  });

  it("allows anchor tags with href only", () => {
    const html = renderToHtml('<a href="https://example.com" onclick="alert(1)">Link</a>');
    expect(html).toContain('href="https://example.com"');
    expect(html).not.toContain("onclick");
  });

  it("allows list elements", () => {
    const html = renderToHtml("<ul><li>Item 1</li><li>Item 2</li></ul>");
    expect(html).toContain("<ul>");
    expect(html).toContain("<li>Item 1</li>");
  });

  it("allows headings h2 and h3", () => {
    const html = renderToHtml("<h2>Heading</h2><h3>Sub</h3>");
    expect(html).toContain("<h2>Heading</h2>");
    expect(html).toContain("<h3>Sub</h3>");
  });

  it("strips <style> tags", () => {
    const html = renderToHtml("<style>body{display:none}</style><p>Content</p>");
    expect(html).not.toContain("<style");
    expect(html).toContain("<p>Content</p>");
  });

  it("strips <iframe> tags", () => {
    const html = renderToHtml('<iframe src="https://evil.com"></iframe><p>Safe</p>');
    expect(html).not.toContain("<iframe");
  });

  // ---------------------------------------------------------------------------
  // Variable interpolation
  // ---------------------------------------------------------------------------

  it("interpolates {{variables}} before sanitization", () => {
    const html = renderToHtml("<p>Hello {{firstName}}, welcome!</p>", { firstName: "Nick" });
    expect(html).toContain("Hello Nick, welcome!");
  });

  it("leaves unresolved placeholders as-is", () => {
    const html = renderToHtml("<p>Hi {{unknownVar}}</p>", {});
    expect(html).toContain("{{unknownVar}}");
  });

  // ---------------------------------------------------------------------------
  // Edge cases
  // ---------------------------------------------------------------------------

  it("handles empty body string", () => {
    const html = renderToHtml("");
    expect(html).toBe("");
  });

  it("returns a React element (Section wrapper)", () => {
    const node = renderCmsBody("<p>Test</p>", {});
    expect(node).toBeTruthy();
    const element = node as React.ReactElement;
    expect(element.type).toBeDefined();
  });
});
