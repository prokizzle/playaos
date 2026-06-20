import { DocViewerRenderers } from "@cyntler/react-doc-viewer";
import { describe, expect, it } from "vitest";

import { type DocViewerRendererLike, excludeUnsafeRenderers, UNSAFE_RENDERER_FILE_TYPE } from "./doc-viewer-renderers";

const bundledRenderers = DocViewerRenderers as DocViewerRendererLike[];

describe("excludeUnsafeRenderers", () => {
  it("the bundled renderer set still ships a txt renderer (guards the PLA-821 assumption)", () => {
    // If this fails, the library changed shape — re-verify the XSS mitigation before
    // trusting the filter (the security guarantee depends on this tag existing).
    const txtRenderers = bundledRenderers.filter((r) => r.fileTypes?.includes(UNSAFE_RENDERER_FILE_TYPE));
    expect(txtRenderers.length).toBeGreaterThan(0);
  });

  it("removes every txt-handling renderer from the real bundle (XSS mitigation)", () => {
    const filtered = excludeUnsafeRenderers(bundledRenderers);
    expect(filtered.every((r) => !r.fileTypes?.includes(UNSAFE_RENDERER_FILE_TYPE))).toBe(true);
  });

  it("retains safe renderers such as pdf", () => {
    const filtered = excludeUnsafeRenderers(bundledRenderers);
    expect(filtered.some((r) => r.fileTypes?.includes("pdf"))).toBe(true);
  });

  it("is a no-op for renderers without a txt type", () => {
    const safe: DocViewerRendererLike[] = [{ fileTypes: ["pdf", "application/pdf"] }, { fileTypes: undefined }];
    expect(excludeUnsafeRenderers(safe)).toHaveLength(2);
  });
});
