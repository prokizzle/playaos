import { describe, expect, it, vi } from "vitest";

const renderMock = vi.hoisted(() => vi.fn());
vi.mock("react-email", () => ({ render: renderMock }));

import { listEmailTemplates, renderEmailTemplatePreview } from "./templates-admin";

describe("listEmailTemplates", () => {
  it("returns the registry with codeOnly flags", () => {
    const templates = listEmailTemplates();
    expect(templates.length).toBeGreaterThan(0);
    expect(templates.find((t) => t.id === "broadcast")?.codeOnly).toBe(false);
    expect(templates.find((t) => t.id === "shift_assignment_notification")?.codeOnly).toBe(true);
    // Preview id differs from its EmailType (member_logistics_notification).
    expect(templates.find((t) => t.id === "member_change_notification")?.codeOnly).toBe(true);
  });
});

describe("renderEmailTemplatePreview", () => {
  // `renderEmailTemplatePreview` lazily imports `./preview-config` (every email
  // component) and `react-email`; under the full-suite run those transforms can
  // exceed the default 5s. Give the first call room, or test 1 times out and its
  // late render call leaks into test 2's assertion (order-dependent failure).
  it("renders a known template to HTML", async () => {
    renderMock.mockResolvedValue("<html>x</html>");
    expect(await renderEmailTemplatePreview("broadcast")).toBe("<html>x</html>");
    expect(renderMock).toHaveBeenCalledOnce();
  }, 20000);

  it("returns null for an unknown template", async () => {
    renderMock.mockClear();
    expect(await renderEmailTemplatePreview("not-a-template")).toBeNull();
    expect(renderMock).not.toHaveBeenCalled();
  }, 20000);
});
